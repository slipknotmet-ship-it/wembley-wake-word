import * as THREE from 'three';
import { SKY } from '../engine/atmosphere.js';
import { BUILD, WIND_PARS } from '../engine/matter.js';
import { FOAM_PARS, SHADE_PARS, shadeUniforms } from './foam.js';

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
/** You lie there a while, and then the tide goes out: when, over how long, and how far. */
const EBBS = 20, EBBING = 12, EBB = 17;
/** How fast wet sand dries, by the second. */
const DRY = 0.16;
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
    uEbb: { value: 0 },                                   // how far the tide has gone out, metres
    uGo: { value: 0 },                                    // which way the water under your hand is going
    uRip: { value: new THREE.Vector3() },
    uTick: { value: 0 },                                  // seconds, for the light that plays on the bed
    uSun: lake.uSun,
    uSunC: { value: new THREE.Color(1, 1, 1) },
    tFoam: lake.tFoam,
    tRip: lake.tRip,
  };
  const shade = shadeUniforms(ctx);
  Object.assign(u, shade.u);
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
      uniform vec3 uA, uB; uniform float uEbb;
      #include <fog_pars_vertex>
      ${EDGE}
      void main() {
        vP = vec2( position.x, - position.z );
        float h = max( deepAt( uA, edge( uA, vP.x ), vP.y ), deepAt( uB, edge( uB, vP.x ), vP.y ) );
        vec4 w = modelMatrix * vec4( position + vec3( 0.0, max( h, 0.075 * smoothstep( ${STAYS.toFixed(1)}, ${(STAYS - 1.5).toFixed(1)}, vP.y + uEbb ) ), 0.0 ), 1.0 );
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vW; varying vec2 vP;
      uniform vec3 uA, uB, uRip, uSun, uSunC; uniform vec4 uWas; uniform vec4 uIn[ ${MAX} ]; uniform float uLight, uGo, uTick, uEbb;
      uniform sampler2D tFoam; uniform highp sampler2DArray tRip;
      #include <fog_pars_fragment>
      #ifdef texture
        #undef texture
        vec4 film( vec3 p ) { return texture( tRip, p, uMip * 0.35 ); }
        vec4 lace( vec2 p ) { return texture( tFoam, p ); }
        #define texture mipRead
      #else
        vec4 film( vec3 p ) { return texture( tRip, p ); }
        vec4 lace( vec2 p ) { return texture( tFoam, p ); }
      #endif
      ${WIND_PARS}
      ${SHADE_PARS}
      ${FOAM_PARS}
      ${EDGE}
      // Wet sand up to where a wave has been. It begins to dry the moment that wave turns round.
      float leftBy( vec3 w, float e, vec2 p, float torn ) {
        float line = w.x > ${UP.toFixed(2)} ? w.y + scallop( p.x, w.z ) * 0.75 + torn : e;
        return smoothstep( - 0.05, 0.35, line - p.y ) * exp( - max( 0.0, w.x - ${UP.toFixed(2)} ) * ${DRY.toFixed(2)} );
      }
      // How much white one wave carries here, and where on its raft that is. It belongs to the wave.
      vec3 white( vec3 w, float e, vec2 p, float na, float nb ) {
        float n = e - p.y;
        if ( n < - 0.1 ) return vec3( 0.0 );
        float age = w.x / ${UP.toFixed(2)}, old = clamp( ( age - 1.0 ) * 1.1, 0.0, 1.0 );
        return vec3( rollAt( n, na, nb, smoothstep( 1.25, 0.25, age ), old ), p.x + ( na - 0.5 ) * 0.5 + w.z * 3.7, drawnOut( n, old ) + w.z * 1.9 );
      }
      void main() {
        vec2 p = vP;
        vec3 v = cameraPosition - vW; float dist = length( v ); v /= dist;
        // Two noises that lie still on the sand, and a third that only ragged edges are made of.
        float nb = textureLod( tNoise, p / 9.0, 0.0 ).b, na = textureLod( tNoise, p / 5.3 + 0.3, 0.0 ).a;
        float torn = ( textureLod( tNoise, p / 1.3, clamp( log2( dist * 0.25 ), 0.0, 5.0 ) ).a - 0.5 ) * 0.30 + ( na - 0.5 ) * 0.30;
        float a0 = edge( uA, p.x ) + torn, b0 = edge( uB, p.x ) + torn;
        float in_ = max( max( a0, b0 ), ${STAYS.toFixed(1)} - uEbb + scallop( p.x, 0.4 ) * 0.4 ) - p.y;
        float sheet = smoothstep( 0.0, 0.05, in_ );
        // What it has left: the sand is dark up to the lines of the last three, and dries.
        float wet = max( sheet, max( leftBy( uA, a0, p, torn ), leftBy( uB, b0, p, torn ) ) );
        wet = max( wet, leftBy( vec3( uWas.z + ${UP.toFixed(2)}, uWas.xy ), 0.0, p, torn ) );
        // And just ahead of a wave that is still coming, its own shade.
        float ahead = smoothstep( - 0.22, 0.0, a0 - p.y ) * ( 1.0 - sheet ) * smoothstep( 1.2, 0.5, uA.x / ${UP.toFixed(2)} );
        if ( max( sheet, max( wet, ahead ) ) < 0.01 ) discard;

        float hx = max( deepAt( uA, a0, p.y ), deepAt( uB, b0, p.y ) );
        float hy = max( deepAt( uA, a0, p.y + 0.12 ), deepAt( uB, b0, p.y + 0.12 ) );
        hx = max( hx, 0.075 * smoothstep( ${STAYS.toFixed(1)}, ${(STAYS - 1.5).toFixed(1)}, p.y + uEbb ) );
        float fall = ( hx - hy ) / 0.12;              // how steeply the front goes down toward the land
        vec2 run = vec2( p.x, p.y - max( a0, b0 ) * 0.8 );
        vec4 two = film( vec3( run * 0.31, uRip.x ) );                 // (this frame of the ripples and the next)
        vec2 rip = ( mix( two.xy, two.zw, uRip.z ) - 0.5 ) * 8.0;
        vec2 sl = rip * mix( 0.050, 0.10, smoothstep( 0.03, 0.12, hx ) ) * ( 1.0 - 0.6 * smoothstep( 8.0, 30.0, dist ) );

        vec3 wa = white( uA, a0, p, na, nb ), wb = white( uB, b0, p, na, nb );
        vec3 w = wa.x > wb.x ? wa : wb;
        // Whatever lies in its way parts it: white piled up against the side it comes from,
        // and two white threads drawn out behind. Close to its foot the light does not get.
        float foot = 1.0;
        for ( int i = 0; i < ${MAX}; i ++ ) {
          vec4 o = uIn[ i ];
          if ( o.w < 0.5 ) continue;
          vec2 d = p - o.xy; float r = length( d ) - o.z * ( 0.85 + 0.35 * na );
          foot *= 1.0 - 0.42 * exp( - max( r, 0.0 ) * 5.0 );
          #ifndef LEAN
          if ( r > 2.6 || in_ < 0.0 ) continue;
          float along = d.y * sign( uGo ), go = min( abs( uGo ), 1.0 );
          float heap = exp( - max( r, 0.0 ) * 7.0 ) * smoothstep( o.z * 0.6, - o.z, along ) * go;
          float trail = exp( - abs( abs( d.x ) - o.z * 0.85 - 0.16 * max( along, 0.0 ) ) * 7.0 ) * smoothstep( - 0.1, 0.3, along ) * exp( - max( along, 0.0 ) * 0.9 );
          float k = clamp( max( heap * 0.9, trail * go * 0.62 ) * ( 0.35 + 1.1 * na ), 0.0, 0.9 ) * sheet;
          if ( k > w.x ) w = vec3( k, p.x, - p.y );
          sl += normalize( d + 1e-4 ) * vec2( 1.0, - 1.0 ) * 0.16 * go * exp( - abs( r - 0.1 ) * 6.0 );
          #endif
        }
        Foam f = foamOf( w.yz, w.x );
        float open = openTo( vW, sl * 0.25, 0.20 );
        // What the foam keeps the sun from, right beside it.
        float shade = foamShade( w.yz, w.x, uSun.xz * 0.085 ) * ( 1.0 - f.a ) * open;

        vec3 nw = normalize( vec3( - sl.x, 1.0, - sl.y - fall * 0.5 ) );
        float c = max( dot( nw, v ), 0.3 * v.y ), fr = 0.02 + 0.98 * pow( 1.0 - c, 5.0 );
        vec3 rd = reflect( - v, nw ); rd.y = abs( rd.y ) + 0.03;
        vec3 sky = skyAt( normalize( rd ), 1.5 );
        vec3 tint = mix( vec3( 1.0 ), skyTint, 0.6 ) * uLight;
        // CLEAR WATER IS A WINDOW. What is given back is what the eye gets from the water itself;
        // how much of the sand is seen through it is what the alpha leaves over.
        float deep = 1.0 - exp( - hx * 7.0 );
        float through = mix( 1.0, 0.50, wet );
        vec3 own = sky * clamp( fr * 0.9 + 0.02, 0.0, 0.6 ) * wet;
        float lift = clamp( fr * 1.5 + 0.05 + 0.06 * smoothstep( 0.0, 0.10, hx ), 0.0, 0.85 );
        vec3 body = vec3( 0.21, 0.40, 0.36 ) * tint * ( 0.10 + 0.50 * deep ) * ( 0.75 + 0.25 * open );
        #ifndef LEAN
          // Light gathered by the ripples, lying on the sand in a net that never holds still.
          vec2 cq = vec2( p.x, - p.y ) * 0.62 + sl * 1.3;
          float net = lace( cq + uTick * vec2( 0.021, 0.013 ) ).x * 0.5 + lace( vec2( cq.y, - cq.x ) * 1.31 - uTick * vec2( 0.017, 0.023 ) ).x * 0.5;
          body += uSunC * vec3( 0.34, 0.32, 0.24 ) * smoothstep( 0.62, 0.95, net ) * open * ( 1.0 - exp( - hx * 30.0 ) ) * exp( - dist / 11.0 ) * ( 1.0 - deep * 0.5 );
        #endif
        // The front stands up, and light comes through it from behind.
        body += vec3( 0.03, 0.17, 0.13 ) * tint * smoothstep( 0.15, 0.9, fall ) * 0.5;
        vec3 under = mix( own, mix( body, sky, lift ), sheet );
        float T = mix( through, 0.64 * ( 1.0 - deep * 0.45 ) * ( 1.0 - lift ), sheet );
        float dim = ( 1.0 - 0.40 * shade ) * foot * ( 1.0 - 0.45 * ahead );
        T *= dim; under *= 1.0 - 0.25 * shade;
        float a = 1.0 - T;

        vec3 pale = foamLit( f, vec2( 0.0, fall * 0.55 ) + sl * 0.5, uSunC, open, uLight ) * ( 0.55 + 0.45 * foot );
        float fa = clamp( f.a * mix( 0.80, 1.0, sqrt( f.body ) ), 0.0, 0.97 ) * sheet;
        // (Laid over a window: both the colour and how much is left of what lies behind.)
        float all = 1.0 - ( 1.0 - a ) * ( 1.0 - fa );
        vec3 col = ( pale * fa + under * ( 1.0 - fa ) ) / max( all, 0.001 );
        a = all;
        // Nobody sees the far ends of it, unless a scene turns the lens: they fade.
        a *= smoothstep( ${BACK.toFixed(1)}, ${(BACK + 5).toFixed(1)}, p.y ) * smoothstep( ${HALF.toFixed(1)}, ${(HALF - 12).toFixed(1)}, abs( p.x ) );
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( col, a );
        #include <fog_fragment>
      }`,
    fog: true, toneMapped: false, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    // Nought in the alpha nobody uses tells upscale.js that this moves like water. It is as
    // near to nought as the water is thick: sand under a hand's breadth of it lies still.
    ...(upscaled ? { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } : {}),
  }));
  mesh.name = 'surf';
  mesh.visible = false;
  mesh.renderOrder = 1;
  mesh.castShadow = mesh.receiveShadow = false;

  const A = u.uA.value, B = u.uB.value, was = u.uWas.value, at = mesh.position;
  let on = false, n = 0, since = 0;

  return {
    mesh,
    /** It brings you here. @param {Array<{x:number,z:number,r:number}>} things  what stands in its way */
    come(x, y, z, light, things = []) {
      n = 0;
      since = u.uEbb.value = 0;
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
      since += dt;
      const out = Math.max(0, Math.min(1, (since - EBBS) / EBBING)), ebb = (u.uEbb.value = out * out * (3 - 2 * out) * EBB);
      // No more of them once it is well out, and when the sand has dried there is nothing left to draw.
      if (ebb > 8) {
        if (out >= 1 && A.x > UP + 4 / DRY) { this.off(); return; }
      } else if (A.x > EVERY) {
        was.set(B.y, B.z, B.x - UP, 0);
        B.copy(A);
        n++;
        A.set(A.x - EVERY, reachOf(n) - ebb, n);
      }
      water.film(u.uRip.value, 1);
      u.uTick.value = (u.uTick.value + dt) % 4096;
      shade.aim();
      u.uGo.value = this.flow(0, 0);
      if (L) u.uSunC.value.copy(L.sun).multiplyScalar(Math.min(1, L.sunI / 3) ** 2);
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
