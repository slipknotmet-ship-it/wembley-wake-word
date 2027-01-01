import * as THREE from 'three';
import { SKY } from '../engine/atmosphere.js';
import { MATTER } from '../engine/matter.js';
import { WET_LIGHT } from './fallsMaps.js';

/**
 * entities/fallsSpray.js - the water that is in the air.
 *
 * Four kinds of it, and one draw for each:
 *   bursts  what the fall throws up where it lands: jets and fans out of the boil
 *   mist    what is left of those, too fine to come down, rolling out over the pool
 *   crown   the sheet of water something heavy throws up going in, tearing as it goes
 *   thrown  the jets, the clots and the single drops that go with it
 *
 * Everything here is on a path of its own, worked out from a clock by the graphics
 * chip. Nothing is moved from here.
 */
const BEAT = /* glsl */`float h1( float n ) { return fract( sin( n * 91.345 + 3.7 ) * 47453.5453 ); }`;

/** How high over its level the pool stands there: what hangs over it fades out into it, and not into a straight line. */
const OVER_POOL = /* glsl */`
uniform sampler2D tSwell; uniform vec4 uPool;
float swellAt( vec2 p ) { vec4 s = texture2D( tSwell, ( p - uPool.xy ) * uPool.zw ); return ( s.x * 65280.0 + s.w * 255.0 ) * ( 3.0 / 65535.0 ) - 1.0; }`;

/** How a burst is lit, when all there is of it is how thick it is and which way its bits lean. */
const SPRAY_LIGHT = /* glsl */`
vec3 sprayAt( vec3 p, vec4 t, vec3 right, vec3 up, vec3 to, float low ) {
	vec3 n = normalize( right * ( t.g - 0.5 ) * 2.6 + up * ( ( t.b - 0.5 ) * 2.2 + 0.25 ) + to );
	float open = clamp( 0.98 - t.a * 0.24 + ( t.r - t.a ) * 0.9, 0.0, 1.0 );
	return whiteAt( p, n, mix( open, open * 0.80, low ), t.a );
}`;

export function createSpray({ DROP, FALL_HALF, lean, sharp, top, light, uMist, fog, maps, basin }) {
  let seed = 911;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  const card = new THREE.PlaneGeometry(1, 1);
  const POOL_Y = `${(-DROP).toFixed(1)}`;
  const many = (n, attrs) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = card.index;
    g.setAttribute('position', card.attributes.position);
    for (const [name, [size, fill]] of Object.entries(attrs)) {
      const a = new Float32Array(n * size);
      for (let i = 0; i < n; i++) { const v = fill(i); for (let k = 0; k < size; k++) a[i * size + k] = v[k]; }
      g.setAttribute(name, new THREE.InstancedBufferAttribute(a, size));
    }
    g.instanceCount = n;
    return g;
  };
  // Over what is behind it, and where it is thick the upscaler is told that this is water.
  const over = { transparent: true, depthWrite: false, toneMapped: false, ...(sharp ? { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } : {}) };
  const mesh = (name, order, g, m) => { const o = new THREE.Mesh(g, m); o.name = name; o.renderOrder = order; o.frustumCulled = false; return o; };

  /* ------------------------------------------------------- off the foot of the fall */
  // Most of them at the foot. The rest come away from the fall at its edges, and go down beside it on their own.
  const AWAY = lean ? 8 : 22, BURSTS = (lean ? 26 : top ? 56 : 42) + AWAY;
  const bursts = mesh('falls-burst', 5, many(BURSTS, {
    // across, out from the fall, when, and how hard
    aAt: [4, (i) => { if (i >= BURSTS - AWAY) return [(i % 2 ? 1 : -1) * (FALL_HALF - 0.1 - rnd() * rnd() * 5), -1.3 - rnd() * 0.8, rnd(), 0.5 + rnd() * 0.9]; const u = (i + rnd()) / (BURSTS - AWAY) * 2 - 1; return [u * (FALL_HALF + 0.9), -1.2 - rnd() * 2.6 - (1 - Math.abs(u)) * 0.5, rnd(), 0.45 + rnd() * rnd() * 0.75]; }],
    aLook: [3, (i) => [[0, 3, 4, 2, 6, 1, 3, 7][i % 8], i >= BURSTS - AWAY ? 2 + rnd() * 9 : 0, 0.55 + rnd() * 0.5]],
  }), new THREE.ShaderMaterial({
    name: 'falls-burst',
    uniforms: { ...fog(), ...SKY, ...light, ...basin, uMist, tSpray: { value: maps.tex.spray } },
    vertexShader: /* glsl */`
      attribute vec4 aAt; attribute vec3 aLook; uniform float uT; uniform sampler2D tSwell; uniform vec4 uPool;
      varying vec2 vC; varying vec3 vP; varying float vAge; varying float vKind; varying vec3 vRight; varying vec3 vUp; varying vec3 vTo; varying float vHigh; varying float vLow;
      #include <fog_pars_vertex>
      ${BEAT}
      void main() {
        float low = step( aLook.y, 0.5 ), last = mix( 2.1, 1.05 + aLook.z * 0.75, low ), beat = uT / last + aAt.z, k = floor( beat ), a = fract( beat );
        // Never the same one twice in the same place.
        float r1 = h1( k + aAt.z * 77.0 ), r2 = h1( k * 1.7 + aAt.x * 13.0 ), r3 = h1( k * 2.3 + aAt.y * 29.0 );
        float hard = aAt.w * ( 0.55 + 0.9 * r1 );
        vec3 c = vec3( aAt.x + ( r2 - 0.5 ) * 2.4, ${POOL_Y}, aAt.y - r3 * 1.3 );
        float t = a * last;
        // Up it goes, and slower and slower, and outward; then it hangs, and comes to bits.
        float size = ( 2.2 + 6.4 * hard ) * ( 1.0 - exp( - t * 3.4 ) ) * 1.15;
        c += vec3( c.x * 0.10 * t, max( 0.0, 1.2 * t - 1.0 * t * t ) * hard, - 1.5 * t * ( 0.5 + r2 ) );
        vec3 eye = cameraPosition - ( modelMatrix * vec4( c, 1.0 ) ).xyz; eye.y = 0.0; vTo = normalize( eye );
        vRight = normalize( cross( vec3( 0.0, 1.0, 0.0 ), vTo ) );
        float tip = ( r3 - 0.5 ) * 0.5 + c.x * 0.035 * - sign( vTo.z );
        vUp = normalize( vec3( 0.0, 1.0, 0.0 ) + vRight * tip );
        vec2 q = vec2( position.x * ( r1 > 0.5 ? 1.0 : - 1.0 ), position.y + 0.5 );
        vec3 p = c + vRight * q.x * size * 1.15 + vUp * ( q.y - 0.07 ) * size + vTo * 0.25;
        vKind = mod( aLook.x + k * 3.0, 8.0 ); vLow = low;
        if ( low < 0.5 ) {
          // Off the edge of it: thrown a little to the side, going down as fast as the rest, and longer the faster.
          float u = t + aLook.y * 0.1, v = 2.0 + 8.0 * u, out2 = sign( aAt.x ) * ( 0.1 + 0.55 * r2 ) * t * 0.9;
          c = vec3( aAt.x + ( r1 - 0.5 ) * 0.8 + out2, 0.5 - aLook.y * 0.35 - 2.0 * u - 4.0 * u * u, aAt.y - 0.5 * t - r3 * 0.6 );
          p = c + vRight * q.x * aAt.w * ( 0.7 + 0.5 * a ) + vec3( 0.0, 1.0, 0.0 ) * ( q.y - 0.3 ) * aAt.w * ( 0.8 + v * 0.085 );
          vKind = 4.0 + mod( aLook.x + k, 4.0 );
        }
        vC = vec2( position.x + 0.5, position.y + 0.5 ); vP = p; vAge = mix( 0.28 + 0.5 * abs( a * 2.0 - 1.0 ), a, low ); vHigh = q.y;
        vec4 mvPosition = viewMatrix * ( modelMatrix * vec4( p, 1.0 ) ); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vC; varying vec3 vP; varying float vAge; varying float vKind; varying vec3 vRight; varying vec3 vUp; varying vec3 vTo; varying float vHigh; varying float vLow;
      uniform sampler2D tSpray; uniform sampler2D tFoam; uniform float uMist;
      #include <fog_pars_fragment>
      ${WET_LIGHT}
      ${OVER_POOL}
      ${SPRAY_LIGHT}
      void main() {
        float k = floor( vKind + 0.5 );
        vec4 t = texture2D( tSpray, ( vec2( mod( k, 4.0 ), floor( k / 4.0 ) ) + clamp( vC, 0.01, 0.99 ) ) * vec2( 0.25, 0.5 ) );
        // Most of a card is empty, and empty costs nothing if it is found out at once.
        if ( t.a < 0.012 && t.r < 0.02 ) discard;
        // It does not fade like a picture, it thins like spray: the thin of it goes first.
        float gone = mix( - 0.05, 0.62, smoothstep( 0.30, 1.0, vAge ) );
      #ifndef LEAN
        // And what would be gone whatever is added to it need not be added to.
        if ( mix( min( t.r + 0.46, 1.0 ), t.a, 0.25 + 0.45 * vAge ) <= gone ) discard;
        // Close to, there is always more in it: the same again, smaller, going the same way.
        float bit = texture2D( tFoam, vec2( dot( vP, vRight ), vP.y - uT * 1.6 ) * 0.62 + k * 0.37 ).r * 0.6 + texture2D( tFoam, vec2( dot( vP, vRight ), vP.y - uT * 2.4 ) * 1.7 + k * 0.21 ).r * 0.4 - 0.46;
        t.r = clamp( t.r + bit * 0.85 * smoothstep( 0.02, 0.35, t.a ), 0.0, 1.0 );
      #endif
        float a = smoothstep( gone, gone + 0.42, mix( t.r, t.a, 0.25 + 0.45 * vAge ) ) * ( 1.0 - smoothstep( 0.78, 1.0, vAge ) ) * smoothstep( 0.0, 0.06, vAge );
        a *= mix( 0.85 * step( ${POOL_Y}, vP.y ), smoothstep( 0.0, 0.9, vP.y - ${POOL_Y} - swellAt( vP.xz ) ) * 0.92, vLow );
        if ( a < 0.01 ) discard;
        gl_FragColor = vec4( sprayAt( vP, t, vRight, vUp, vTo, 1.0 - smoothstep( 0.0, 0.5, vHigh ) ), a );
        #include <fog_fragment>
      }`,
    side: THREE.DoubleSide, fog: true, ...over,
  }));

  /* ------------------------------------------------------------------------- mist */
  // Cut into slices that face the eye. Each only adds what hangs between it and the next, and
  // the rock in between hides its share of them, which is all that soft edges are.
  const SLICES = lean ? 4 : top ? 7 : 5, R = 17;
  const mist = mesh('falls-mist', 8, many(SLICES, { aI: [1, (i) => [SLICES - 1 - i]] }), new THREE.ShaderMaterial({
    name: 'falls-mist',
    uniforms: { ...fog(), ...SKY, ...light, uMist, uHand: { value: new THREE.Vector3(0, 99, 0) }, uHit: { value: new THREE.Vector4(0, 0, 0, -1) }, tNoise: MATTER.tNoise, tRock: basin.tRock, uPool: basin.uPool, tSwell: basin.tSwell },
    vertexShader: /* glsl */`
      attribute float aI; varying vec3 vP; varying float vStep; varying float vNear;
      void main() {
        vec3 c = ( viewMatrix * ( modelMatrix * vec4( 0.0, ${(-DROP + 5).toFixed(1)}, - 6.0, 1.0 ) ) ).xyz;
        float z0 = max( 1.2, - c.z - ${R.toFixed(1)} ), z1 = max( z0 + 1.0, - c.z + ${R.toFixed(1)} );
        vStep = ( z1 - z0 ) / ${SLICES.toFixed(1)};
        float z = z0 + ( aI + 0.5 ) * vStep, r = sqrt( max( 0.0, ${(R * R).toFixed(1)} - ( z + c.z ) * ( z + c.z ) ) );
        vec3 v = vec3( c.xy + position.xy * 2.0 * r, - z );
        vNear = smoothstep( 1.0, 5.0, z );
        vec4 w = vec4( v - viewMatrix[ 3 ].xyz, 0.0 ) * viewMatrix;
        vP = w.xyz - modelMatrix[ 3 ].xyz;
        gl_Position = projectionMatrix * vec4( v, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vP; varying float vStep; varying float vNear; uniform float uMist; uniform sampler2D tNoise; uniform sampler2D tRock; uniform vec4 uHit; uniform vec3 uHand;
      ${WET_LIGHT}
      ${OVER_POOL}
      void main() {
        float h = vP.y - ${POOL_Y};
        if ( h < - 1.0 ) discard;
        float side = max( abs( vP.x ) - ${(FALL_HALF - 0.5).toFixed(1)}, 0.0 ), out2 = max( - 2.0 - vP.z, 0.0 ), r = length( vec2( side, out2 ) );
        float tall = 2.6 + 7.5 * exp( - r * 0.20 ) + 4.0 * smoothstep( 5.0, 14.0, abs( vP.x ) ) * exp( - out2 * 0.12 );
        float rim = 1.0 - smoothstep( 0.62, 0.98, length( vP - vec3( 0.0, ${(-DROP + 5).toFixed(1)}, - 6.0 ) ) / ${R.toFixed(1)} );
        float most = rim * ( exp( - r * 0.115 ) + 0.9 * exp( - r * 0.45 ) ) * exp( - max( h, 0.0 ) / tall ), hang = 0.0;
        // And what is left hanging of something that went in.
        if ( uHit.w > 0.0 ) { vec3 q = vP - uHit.xyz - vec3( 0.0, 1.4 + uHit.w * 1.1, 0.0 ); hang = 2.6 * smoothstep( 0.05, 0.9, uHit.w ) * exp( - dot( q, q ) / ( 2.0 + uHit.w * 5.0 ) ); }
        // Most of a slice has next to nothing in it. That much is known before a single picture is looked at.
        if ( most + hang < 0.012 ) discard;
        h -= swellAt( vP.xz );
        if ( h < 0.0 ) discard;
        // It rolls out low over the water, and climbs where the wall turns it up.
        vec2 go = vec2( sign( vP.x ) * 0.5, - 1.0 ) * uT;
      #ifdef LEAN
        float n = texture2D( tNoise, vec2( vP.x + vP.z * 0.7 + go.x * 0.3, h - uT * 0.7 ) * 0.06 ).a;
      #else
        float n = texture2D( tNoise, vP.xz * 0.043 - go * 0.050 + vec2( 0.0, h * 0.03 ) ).b * 0.55 + texture2D( tNoise, vec2( vP.x + vP.z * 0.7, h - uT * 0.9 ) * 0.085 + 0.3 ).a * 0.45;
      #endif
        float rho = most * smoothstep( 0.22, 0.72, n + 0.20 * exp( - r * 0.3 ) ) + hang * smoothstep( 0.20, 0.75, n );
        // A slice ends in a line where it meets something. So there is none of it left where it does:
        // the water is known, and the picture of where the rock stands says the rest.
        float rock = smoothstep( - 0.6, 1.8, texture2D( tRock, ( vP.xz - uPool.xy ) * uPool.zw ).r * 8.0 - 2.0 + h * 0.3 );
        rho *= smoothstep( 0.0, 1.3, h );
        // Nor about the hand, in whichever slice it is just falling through: the line went right across its palm.
        vec3 f = vec3( viewMatrix[ 0 ][ 2 ], viewMatrix[ 1 ][ 2 ], viewMatrix[ 2 ][ 2 ] ), q2 = vP - uHand;
        float deep = dot( q2, f );
        rho *= mix( smoothstep( 0.6, 1.6, abs( deep ) ), 1.0, smoothstep( 1.0, 2.3, length( q2 - f * deep ) ) );
        float a = 1.0 - exp( - rho * vStep * 0.46 * uMist * vNear * mix( 0.25, 1.0, rock ) );
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( whiteAt( vP, normalize( vec3( ( n - 0.5 ) * 2.0, 0.75, - 0.5 ) ), 0.80 + 0.35 * ( n - 0.4 ), 0.35 ), a * 0.94 );
      }`,
    ...over, depthTest: true,
  }));

  /* -------------------------------------------------------------- somebody goes in */
  const uHit = mist.material.uniforms.uHit, uBig = { value: 1 };
  // The crown and the column are sheets. A point of them knows when it left the water and how hard.
  const AROUND = lean ? 40 : 84, UP = lean ? 8 : 16, sheets = new THREE.BufferGeometry();
  {
    const P = [], I = [];
    for (let s = 0; s < 2; s++) for (let j = 0; j <= UP; j++) for (let i = 0; i <= AROUND; i++) P.push(i / AROUND, j / UP, s);
    const W = AROUND + 1, S = W * (UP + 1);
    for (let s = 0; s < 2; s++) for (let j = 0; j < UP; j++) for (let i = 0; i < AROUND; i++) { const k = s * S + j * W + i; I.push(k, k + 1, k + W, k + W, k + 1, k + W + 1); }
    sheets.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    sheets.setIndex(I);
  }
  const PATH = /* glsl */`
    // Thrown from the water, slowed a little by the air, and back down again.
    vec3 flung( vec3 v, float t ) { float k = ( 1.0 - exp( - 0.55 * t ) ) / 0.55; return v * k + vec3( 0.0, - 4.9 * t * t, 0.0 ); }`;
  const crown = mesh('falls-crown', 9, sheets, new THREE.ShaderMaterial({
    name: 'falls-crown',
    uniforms: { ...fog(), ...SKY, ...light, uHit, uBig, tFall: { value: maps.tex.fall }, tFoam: { value: maps.tex.foam } },
    vertexShader: /* glsl */`
      uniform vec4 uHit; uniform float uBig; uniform sampler2D tFoam; varying vec3 vP; varying vec3 vS; varying float vOld; varying vec3 vE; varying float vGone;
      #include <fog_pars_vertex>
      ${PATH}
      vec3 put( vec3 s, float t ) {
        float a = s.x * 6.2832, in2 = s.z;
        float f = textureLod( tFoam, vec2( s.x * 1.0, 0.21 + in2 * 0.4 ), 3.0 ).r, g = textureLod( tFoam, vec2( s.x * 3.0, 0.63 ), 3.0 ).r, e = textureLod( tFoam, vec2( s.x * 8.0, 0.4 ), 2.0 ).r;
        float finger = ( f - 0.45 ) * 1.3 + ( g - 0.45 ) * 1.1 + ( e - 0.45 ) * 0.7;
        // The first of it goes highest. What follows is slower, and is still joined to the pool when the rim has come down.
        float born = s.y * mix( 0.30, 0.42, in2 ), late = mix( 1.0, 0.62, s.y );
        vec3 v = mix( vec3( 3.1, 5.0, 0.0 ), vec3( 0.9, 8.4, 0.0 ), in2 ) * late;
        v.y *= 1.0 + finger * 0.70; v.x *= 1.0 + finger * 0.45;
        vec3 d = vec3( cos( a ), 1.0, sin( a ) );
        vec3 p = vec3( d.x, 0.0, d.z ) * mix( 0.75, 0.35, in2 ) + flung( vec3( d.x * v.x, v.y, d.z * v.x ), max( t - born, 0.0 ) );
        // Nobody throws water the same in every direction: most of it goes the way the boat was going.
        p += vec3( - 0.5, 0.0, - 0.9 ) * t * ( 0.6 + finger );
        p += ( textureLod( tFoam, vec2( s.x * 2.0 + t * 0.1, s.y * 0.5 + 0.1 ), 2.0 ).xzw - 0.5 ) * vec3( 0.7, 0.3, 0.7 ) * min( t * 2.0, 1.0 );
        return p * uBig;
      }
      void main() {
        float t = uHit.w; vec3 p = put( position, t ); vS = position;
        vOld = t - position.y * mix( 0.30, 0.42, position.z ); vGone = p.y;
        vP = uHit.xyz + p; vec4 w = modelMatrix * vec4( vP, 1.0 ); vE = w.xyz - cameraPosition;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vP; varying vec3 vS; varying float vOld; varying vec3 vE; varying float vGone; uniform sampler2D tFall; uniform sampler2D tFoam; uniform vec4 uHit;
      #include <fog_pars_fragment>
      ${WET_LIGHT}
      void main() {
        if ( vOld <= 0.0 || vGone < - 0.25 ) discard;
        vec4 a = texture2D( tFall, vec2( vS.x * 3.0 + vS.z * 0.4, 0.3 - vS.y * 0.42 ) ), b = texture2D( tFoam, vec2( vS.x * 4.0, vS.y * 1.1 + vS.z * 0.5 ) );
        // A sheet of water does not fade. Holes come in it, they grow, and then there is only the net between them, and then drops.
        float old = smoothstep( 0.02, 0.50, vOld ) * 0.86 + 0.14 + 0.16 * vS.z, body = a.r * 0.70 + b.r * 0.42 + ( 0.5 - vS.y ) * - 0.30;
        // Right at the lens it would be a rag hung across the picture: it has come apart by then.
        old = mix( 1.25, old, smoothstep( 2.6, 5.2, length( vE ) ) );
        float keep = smoothstep( mix( 0.02, 0.86, old ), mix( 0.22, 1.02, old ), body );
        keep *= smoothstep( - 0.25, 0.25, vGone );
        if ( keep < 0.02 ) discard;
        vec3 e = normalize( vE ), n = normalize( cross( dFdx( vP ), dFdy( vP ) ) ); n *= - sign( dot( n, e ) );
        n = normalize( n + vec3( a.g - 0.5, a.b - 0.5, b.b - 0.5 ) * 1.5 );
        float nv = max( dot( n, - e ), 0.0 ), fr = 0.03 + 0.97 * pow( 1.0 - nv, 4.0 );
        float froth = smoothstep( 0.15, 0.55, a.r * 0.85 + b.r * 0.25 + old * 0.75 + 0.15 * vS.z );
        // Glass where it is whole, lit through from behind; white where it is going to pieces.
        vec3 clear = mix( vec3( 0.22, 0.36, 0.34 ), vec3( 0.55, 0.70, 0.68 ), a.a ) * uLight + skyAt( normalize( vec3( reflect( e, n ).x, 0.5, reflect( e, n ).z ) ), 3.0 ) * fr * 0.55;
        vec3 col = mix( clear, whiteAt( vP, n, clamp( 0.55 + ( a.r - a.a ) * 1.3 + 0.25 * b.g, 0.0, 1.0 ), 0.4 ) * 1.04, froth );
        gl_FragColor = vec4( col, keep * mix( 0.72, 0.97, froth ) );
        #include <fog_fragment>
      }`,
    side: THREE.DoubleSide, fog: true, ...over,
  }));

  const CLOTS = lean ? 34 : 72, DROPS = lean ? 120 : 420;
  const thrown = mesh('falls-splash', 10, many(CLOTS + DROPS, {
    // which way, how wide, when it left, which picture, and whether it is a single drop
    aV: [4, (i) => {
      const a = rnd() * Math.PI * 2, drop = i >= CLOTS, mid = !drop && i % 3 === 0;
      const out = drop ? 0.6 + 5.2 * Math.sqrt(rnd()) : mid ? rnd() * 1.0 : 1.2 + rnd() * 2.2, up = drop ? 3.5 + rnd() * 7.5 * (1 - out / 9) : mid ? 4.5 + rnd() * 4.6 : 3.4 + rnd() * 3.0;
      return [Math.cos(a) * out - 0.5, up, Math.sin(a) * out - 0.8, drop ? 0.012 + 0.05 * Math.pow(rnd(), 4) : 0.8 + rnd() * 1.3];
    }],
    aK: [4, (i) => [rnd() * (i < CLOTS ? 0.46 : 0.30), [4, 6, 5, 7, 4, 6, 7, 5][i % 8], i >= CLOTS ? 1 : 0, rnd()]],
  }), new THREE.ShaderMaterial({
    name: 'falls-splash',
    uniforms: { ...fog(), ...SKY, ...light, uHit, uBig, tSpray: { value: maps.tex.spray } },
    vertexShader: /* glsl */`
      attribute vec4 aV; attribute vec4 aK; uniform vec4 uHit; uniform float uBig;
      varying vec2 vC; varying vec3 vP; varying float vAge; varying vec2 vK; varying vec3 vRight; varying vec3 vUp; varying vec3 vTo;
      #include <fog_pars_vertex>
      ${PATH}
      void main() {
        float t = uHit.w - aK.x, one = aK.z;
        vec3 v = aV.xyz * uBig, c = uHit.xyz + vec3( normalize( v.xz + 0.001 ) * ( 0.2 + 1.5 * fract( aK.w * 7.3 ) ), 0.0 ).xzy + flung( v, max( t, 0.0 ) );
        vec3 go = v * exp( - 0.55 * t ) + vec3( 0.0, - 9.8 * t, 0.0 );
        vTo = normalize( cameraPosition - ( modelMatrix * vec4( c, 1.0 ) ).xyz );
        // Drawn out the way it is going, as the eye sees it: thrown water has heads and tails.
        vec3 side = cross( go, vTo ); vRight = side / max( length( side ), 0.001 ); vUp = cross( vTo, vRight );
        float s = aV.w * uBig, age = clamp( t / mix( 0.75 + aK.w * 0.6, 1.9, one ), 0.0, 1.0 );
        // One that comes right at the lens would be a white rag across the picture. It is drops by then.
        age = mix( min( 1.0, age + 0.7 * ( 1.0 - smoothstep( 4.2, 6.6, length( cameraPosition - ( modelMatrix * vec4( c, 1.0 ) ).xyz ) ) ) ), age, one );
        vec2 q = one > 0.5 ? position.xy * vec2( s, s + length( go ) * 0.013 ) : vec2( position.x * ( aK.w > 0.5 ? 1.0 : - 1.0 ), position.y + 0.15 ) * s * ( 0.55 + 1.7 * age );
        // A tail points back, so a clot on its way down is the other way up.
        if ( one < 0.5 && go.y < 0.0 ) { float k = smoothstep( 0.0, - 2.5, go.y ); vUp = normalize( mix( vUp, vec3( 0.0, 1.0, 0.0 ), k ) ); }
        vec3 p = c + vRight * q.x + vUp * q.y;
        vC = position.xy + 0.5; vP = p; vAge = age; vK = vec2( aK.y, one );
        float there = step( 0.0, t ) * step( t * 0.0 + uHit.y - 0.1, c.y ) * step( age, 0.999 );
        vec4 mvPosition = viewMatrix * ( modelMatrix * vec4( p, 1.0 ) );
        gl_Position = there < 0.5 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vC; varying vec3 vP; varying float vAge; varying vec2 vK; varying vec3 vRight; varying vec3 vUp; varying vec3 vTo; uniform sampler2D tSpray; uniform vec4 uHit;
      #include <fog_pars_fragment>
      ${WET_LIGHT}
      ${SPRAY_LIGHT}
      void main() {
        if ( vK.y > 0.5 ) {
          // One drop is a lens: the sky upside down in it, so bright below and dark above, and a spark.
          vec2 q = vC * 2.0 - 1.0; float r = dot( q, q ); if ( r > 1.0 ) discard;
          vec3 c = mix( uShadeC * 1.05, uShadeC * 0.45, smoothstep( - 0.5, 0.7, q.y ) ) + uShadeC * smoothstep( 0.25, 0.0, length( q - vec2( 0.25, 0.45 ) ) );
          gl_FragColor = vec4( c, ( 1.0 - r * r ) * 0.85 );
        } else {
          float k = floor( vK.x + 0.5 );
          vec4 t = texture2D( tSpray, ( vec2( mod( k, 4.0 ), floor( k / 4.0 ) ) + clamp( vC, 0.01, 0.99 ) ) * vec2( 0.25, 0.5 ) );
          float gone = mix( - 0.05, 0.66, smoothstep( 0.25, 1.0, vAge ) );
          float a = smoothstep( gone, gone + 0.36, mix( t.r, t.a, 0.15 + 0.3 * vAge ) ) * ( 1.0 - smoothstep( 0.8, 1.0, vAge ) );
          a *= smoothstep( - 0.15, 0.5, vP.y - uHit.y );
          if ( a < 0.01 ) discard;
          gl_FragColor = vec4( sprayAt( vP, t, vRight, vUp, vTo, 0.0 ) * 1.03, a * 0.95 );
        }
        #include <fog_fragment>
      }`,
    side: THREE.DoubleSide, fog: true, ...over,
  }));
  crown.visible = thrown.visible = false;

  return {
    meshes: [bursts, mist, crown, thrown],
    /** What is not part of the place, and has no business in a picture of it. */
    loose: [crown, thrown],
    /** In the set's own space. `big` is 1 for a boat. */
    hit(x, y, z, big) { uHit.value.set(x, y, z, 0.0001); uBig.value = big; crown.visible = thrown.visible = true; },
    fly(dt) { if (uHit.value.w > 0) { uHit.value.w += dt; if (uHit.value.w > 2.4) crown.visible = thrown.visible = false; } },
    off() { crown.visible = thrown.visible = false; uHit.value.w = -1; },
    /** Where the hand is, in the set's own space. */
    hand(x, y, z) { mist.material.uniforms.uHand.value.set(x, y, z); },
  };
}
