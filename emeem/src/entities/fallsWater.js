import * as THREE from 'three';
import { SKY } from '../engine/atmosphere.js';
import { MATTER, BUILD } from '../engine/matter.js';
import { createFlow, POOL } from './fallsFlow.js';
import { createFallsMaps, WET_LIGHT } from './fallsMaps.js';
import { createSpray } from './fallsSpray.js';

/**
 * entities/fallsWater.js - the waterfall itself, and the pool it comes down into.
 *
 * falls.js directs the shot and fallsSet.js builds the gorge; every drop of water in
 * it is from here. fallsFlow.js says what the pool is doing, fallsMaps.js what white
 * water looks like close to, fallsSpray.js throws what leaves the surface.
 *
 * ONE CLOCK RULES THE FALL. Each point of the curtain knows how long water takes to
 * get there from the edge. What is drawn there is whatever went over that long ago.
 * So it falls faster the lower it is, and is drawn out as it goes, without anybody
 * having to say so: that is simply what falling does to a thing.
 *
 * Axes as in fallsSet.js: the lip at z = 0, +Z upstream, y = 0 the lake, -DROP the pool.
 */
const SPEED = 2.7, LIMIT = 23;       // metres a second at the edge, and where the air holds it

/** A pattern that goes with the current and is never pulled out of shape: two of it, each begun again while the other is seen. */
const ADRIFT = /* glsl */`
const float TURN = 1.5;
vec4 adrift( vec2 p, vec2 run ) {
	float a = fract( uT / TURN ), b = fract( uT / TURN + 0.5 );
	vec2 jump = vec2( floor( uT / TURN ) * 0.713, floor( uT / TURN + 0.5 ) * 0.377 );
	return vec4( p - run * ( a - 0.5 ) * TURN + jump.x * 3.0, p - run * ( b - 0.5 ) * TURN + jump.y * 3.0 );
}
float driftMix() { return abs( fract( uT / TURN ) * 2.0 - 1.0 ); }
`;

/** How deep the water has gone `t` seconds after the edge, and how fast it is then. */
function fallen() {
  const N = 240, D = new Float32Array(N), V = new Float32Array(N), H = 1 / 40;
  let v = SPEED * 0.55, d = 0;
  for (let i = 0; i < N; i++) { D[i] = d; V[i] = v; for (let k = 0; k < 4; k++) { v += 9.81 * (1 - (v * v) / (LIMIT * LIMIT)) * (H / 4); d += v * (H / 4); } }
  return { D, V, H, N, time(x) { let i = 0; while (i < N - 2 && D[i + 1] < x) i++; return (i + (x - D[i]) / (D[i + 1] - D[i])) * H; } };
}

/**
 * @param {object} ctx
 * @param {{DROP:number, FALL_HALF:number, uT:object, uLight:object, uMist:object, rocks:() => THREE.Object3D[], found?:(rocks:THREE.Object3D[]) => void}} o
 *   rocks: everything that might stand in the pool, for the water to find its way round
 *   found: told when it has
 */
export function createFallsWater(ctx, { DROP, FALL_HALF, uT, uLight, uMist, rocks, found }) {
  const renderer = ctx.engine.renderer, lean = BUILD.lean, began = performance.now();
  const group = new THREE.Group();
  group.name = 'falls-wet';
  const maps = createFallsMaps(renderer, { lean });
  maps.first();
  const fell = fallen();
  // The smallest phones draw the same water with half the looking: LEAN in the shaders, which matter.js has said already.
  const sharp = THREE.ShaderChunk.common.includes('mipRead');
  const light = { uT, uLight, uSunC: { value: new THREE.Vector3(1, 1, 1) }, uShadeC: { value: new THREE.Vector3(0.7, 0.75, 0.8) }, uSunD: { value: ctx.engine.sunDir.clone().normalize() } };
  // In the gorge the light comes from behind the camera (renderer.js turns it round).
  light.uSunD.value.set(-0.56, 0.68, -0.47).normalize();
  const fog = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

  const flow = createFlow({ dx: lean ? 0.42 : 0.25, half: FALL_HALF, reach: 2.0, seed: 5 });
  const picture = () => { const t = new THREE.DataTexture(new Uint8Array(flow.nx * flow.nz * 4), flow.nx, flow.nz, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  /** What the pool is doing, for the graphics chip: [height hi, slope x, slope z, rock] and [run x, run z, foam, air]. */
  const tSwell = picture(), tRun = picture();
  const wide = POOL.x1 - POOL.x0, deep = POOL.z1 - POOL.z0;
  const basin = {
    tSwell: { value: tSwell }, tRun: { value: tRun }, tFoam: { value: maps.tex.foam }, tNoise: MATTER.tNoise, tRock: { value: null },
    tGorge: { value: null }, uGorge: { value: new THREE.Matrix4() }, uSeen: { value: 0 },
    uPool: { value: new THREE.Vector4(POOL.x0, POOL.z0, 1 / wide, 1 / deep) },
  };

  const fall = createCurtain();
  const pool = createPool();
  const spray = createSpray({ DROP, FALL_HALF, lean, sharp, top: (ctx.engine.level ?? 2) > 2, light, uMist, fog, maps, basin });
  group.add(pool, fall, ...spray.meshes);

  /* ------------------------------------------------------------------- the fall */
  /** Where the face of it is, `d` metres down: it is thrown clear of the rock, and the air slows that. */
  function path(k) { return (d) => -0.35 * k - 2.0 * (1 - Math.exp(-Math.max(0, d - 2) / 13)); }
  function createCurtain() {
    const COLS = lean ? 26 : 56, rows = [];
    // The river, the bend, and the drop: [z, y, metres fallen, seconds since the edge]
    for (let i = 0; i < 7; i++) rows.push([13 - i * 1.9, 0.22, 0, -(13 - i * 1.9) / SPEED]);
    const BEND = lean ? 6 : 10;
    for (let i = 1; i <= BEND; i++) { const a = (i / BEND) * Math.PI * 0.5, d = 2.2 * (1 - Math.cos(a)); rows.push([-0.35 + 1.95 * (1 - Math.sin(a)), 0.22 - d, d, 0]); }
    const LONG = lean ? 26 : 48;
    for (let i = 1; i <= LONG; i++) { const d = 2.2 + Math.pow(i / LONG, 1.15) * (DROP - 1.4); rows.push([path(1)(d), 0.22 - d, d, 0]); }
    for (const r of rows) if (r[3] === 0) r[3] = fell.time(Math.max(0, r[2]));
    const P = [], A = [], F = [], N = [], I = [];
    // The river bed is not a kerb. Where a rib of it stands up, less comes over, and comes over later.
    const bed = (x) => 0.5 + 0.5 * Math.sin(x * 0.83 + 1.1) * Math.sin(x * 1.9 + 0.4) + 0.22 * Math.sin(x * 3.7 + 2.0);
    // Nor does it come over all at once. Neighbouring ropes are a little ahead of one another, or the gulps
    // would be bars across the whole of it.
    const lag = (x) => 0.20 * Math.sin(x * 0.9 + 1.0) + 0.13 * Math.sin(x * 2.3 + 0.5) + 0.055 * Math.sin(x * 5.3 + 2.2);
    rows.forEach(([z, y, d, t], j) => {
      const a = rows[Math.max(0, j - 1)], b = rows[Math.min(rows.length - 1, j + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ny = -(b[0] - a[0]) / l, nz = (b[1] - a[1]) / l;
      for (let i = 0; i <= COLS; i++) {
        const u = (i / COLS) * 2 - 1, over = Math.min(1, d / 3), full = Math.max(0, Math.min(1, bed(u * 7)));
        // Wider than the water: the ragged edge needs room to be ragged in.
        const x = u * (FALL_HALF + 0.3 + 1.5 * Math.min(1, d / 24)), back = Math.pow(Math.abs(u), 3) * 1.0;
        P.push(x, y + (full - 0.6) * 0.34 * (1 - over * 0.4) - Math.pow(Math.abs(u), 6) * 0.3, z + back + (0.6 - full) * 0.55 * over);
        const late = Math.min(1, d / 10);
        A.push(x, t - lag(x) * late * late * (3 - 2 * late), d, Math.max(SPEED, fell.V[Math.min(fell.N - 1, Math.max(0, Math.round(t / fell.H)))]));
        F.push(full, u);
        const nx = Math.sign(u) * u * u * 0.55, k = Math.hypot(nx, 1);
        N.push(nx / k, ny / k, nz / k);
      }
    });
    const R = COLS + 1;
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < COLS; i++) { const k = j * R + i; I.push(k, k + 1, k + R, k + R, k + 1, k + R + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('aFall', new THREE.Float32BufferAttribute(A, 4));
    g.setAttribute('aBed', new THREE.Float32BufferAttribute(F, 2));
    g.setIndex(I);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: 'falls-water',
      uniforms: { ...fog(), ...SKY, ...light, tFall: { value: maps.tex.fall } },
      vertexShader: /* glsl */`
        attribute vec4 aFall; attribute vec2 aBed; uniform sampler2D tFall; uniform float uT;
        varying vec4 vFall; varying vec2 vBed; varying vec3 vP; varying vec3 vN; varying vec3 vE;
        #include <fog_pars_vertex>
        void main() {
          vFall = aFall; vBed = aBed; vN = normal;
          float tau = uT - aFall.y;
          // It comes in gulps, and a gulp stands out from the rest of it all the way down.
          float a = textureLod( tFall, vec2( aFall.x / 14.0, tau * 0.42 ), 6.0 ).a, b = textureLod( tFall, vec2( aFall.x / 5.3, tau * 1.25 ), 5.5 ).a;
          float much = smoothstep( 0.5, 14.0, aFall.z );
          vec3 p = position + normal * ( ( a - 0.42 ) * 3.6 + ( b - 0.42 ) * 0.9 ) * much;
          p.y += ( aFall.z <= 0.01 ? ( a - 0.4 ) * 0.5 : 0.0 );
          vP = p;
          vec4 w = modelMatrix * vec4( p, 1.0 ); vE = w.xyz - cameraPosition;
          vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        varying vec4 vFall; varying vec2 vBed; varying vec3 vP; varying vec3 vN; varying vec3 vE;
        uniform sampler2D tFall;
        #include <fog_pars_fragment>
        ${WET_LIGHT}
        vec4 rd( vec2 p ) { return texture2D( tFall, p ); }
        void main() {
          float x = vFall.x, d = vFall.z, v = vFall.w;
          vec3 e = normalize( vE );
          vec2 slip = clamp( e.xy / max( abs( e.z ), 0.3 ), - 1.8, 1.8 );      // how the things behind slide past the things in front
          float torn = smoothstep( 1.2, 11.0, d );
          float gulp = rd( vec2( x / 9.0 + 0.11, ( uT - vFall.y * 1.02 ) * 0.62 ) ).a;
          vec4 a = rd( vec2( x / 5.3, ( uT - vFall.y ) * 1.25 ) );
          vec4 b = rd( vec2( ( x + slip.x * 0.7 ) / 3.7 + 0.31, ( uT - vFall.y * 1.07 + slip.y * 0.7 / v ) * 1.55 + 0.2 ) );
          vec4 c = rd( vec2( ( x + slip.x * 1.7 ) / 7.1 + 0.63, ( uT - vFall.y * 1.15 + slip.y * 1.7 / v ) * 1.05 + 0.7 ) );
        #ifdef LEAN
          float big = 0.42 + ( gulp - 0.42 ) * 0.5, rag = smoothstep( 9.0, 30.0, d );
          vec4 g1 = rd( vec2( mix( x / 1.9, x / 3.3, rag ) + 0.17, ( uT - vFall.y * 0.985 ) * mix( 2.9, 7.0, rag ) ) );
          a.r = clamp( a.r * mix( 0.62, 0.24, rag ) + g1.r * mix( 0.55, 0.80, rag ) - 0.05 * ( 1.0 - rag ), 0.0, 1.0 ); a.yz = mix( a.yz, g1.yz, 0.45 + 0.25 * rag ); a.a = mix( a.a, g1.a, rag );
        #else
          float big = rd( vec2( x / 21.0 + 0.37, ( uT - vFall.y ) * 0.31 ) ).a;
          // And each rope is a bundle of finer ones, going at speeds of their own.
          vec4 g1 = rd( vec2( ( x + slip.x * 0.1 ) / 1.9 + 0.17, ( uT - vFall.y * 0.985 ) * 2.9 ) ), g2 = rd( vec2( ( x + slip.x * 0.9 ) / 1.5 + 0.51, ( uT - vFall.y * 1.06 ) * 3.7 ) );
          a.r = clamp( a.r * 0.62 + g1.r * 0.55 - 0.05, 0.0, 1.0 ); a.yz = a.yz * 0.55 + g1.yz * 0.45;
          b.r = clamp( b.r * 0.62 + g2.r * 0.55 - 0.05, 0.0, 1.0 ); b.yz = b.yz * 0.55 + g2.yz * 0.45;
          // Lower down the air has had its way with them: no more threads, only clots and rags, close together.
          float rag = smoothstep( 9.0, 30.0, d ); vec4 g3 = rd( vec2( ( x + slip.x * 0.2 ) / 3.3 + 0.71, ( uT - vFall.y * 0.99 ) * 8.3 ) );
          vec4 g4 = rd( vec2( ( x + slip.x * 1.1 ) / 2.7 + 0.23, ( uT - vFall.y * 1.08 ) * 6.1 ) );
          a.r = mix( a.r, a.r * 0.24 + g3.r * 0.80, rag ); a.yz = mix( a.yz, a.yz * 0.3 + g3.yz * 0.7, rag ); a.a = mix( a.a, g3.a, rag );
          b.r = mix( b.r, b.r * 0.24 + g4.r * 0.80, rag ); b.yz = mix( b.yz, g4.yz, rag * 0.8 ); b.a = mix( b.a, g4.a, rag );
          c.r = mix( c.r, c.r * 0.35 + g4.a * 0.75, rag );
          gulp = mix( gulp, g4.a * 0.6 + g3.a * 0.4, rag * 0.8 ); big = mix( big, 0.44, rag * 0.6 );
        #endif
          // How much there is of it here: what came over the edge, in gulps, and less and less toward the sides.
          float side = 1.0 - abs( vBed.y );
          float much = 0.66 + 0.40 * vBed.x + ( big - 0.42 ) * 1.5 + ( gulp - 0.42 ) * 0.9 + 0.30 * smoothstep( 14.0, 40.0, d );
          much -= ( 1.0 - smoothstep( 0.0, 0.34, side + ( gulp - 0.42 ) * 0.5 ) ) * 1.15 * smoothstep( - 0.5, 2.5, d );
          much = mix( 1.6, much, torn );
          float fa = smoothstep( 0.0, 0.46, a.r - 0.48 + much * 0.36 );
          float fb = smoothstep( 0.0, 0.44, b.r - 0.38 + much * 0.40 );
          float fc = smoothstep( 0.0, 0.50, c.r - 0.28 + much * 0.44 );
          vec3 N0 = normalize( vN + vec3( 0.0, 0.0, 0.001 ) );
          #define BUMP( t, k ) normalize( N0 + vec3( ( 0.5 - t.y ) * - k, ( t.z - 0.5 ) * k * 0.7, 0.0 ) )
          // In the folds between the ropes there is less light: the average about here against what is here.
          float oa = clamp( 0.70 + ( a.r - a.a ) * 1.2, 0.0, 1.0 ), ob = clamp( 0.58 + ( b.r - b.a ) * 1.2, 0.0, 1.0 ), oc = clamp( 0.38 + ( c.r - c.a ) * 1.4, 0.0, 1.0 );
          vec3 ca = whiteAt( vP, BUMP( a, 2.3 ), oa, a.r );
        #ifdef LEAN
          vec3 deep = whiteAt( vP, N0, 0.5, 0.6 ), cb = deep * ( 0.66 + 0.56 * ob * ( 1.0 - 0.45 * fa ) ), cc = deep * ( 0.56 + 0.50 * oc * ( 1.0 - 0.35 * fb ) );
        #else
          vec3 deep = whiteAt( vP, N0, 0.52, 0.6 );
          vec3 cb = whiteAt( vP + vec3( 0.0, 0.0, 0.7 ), BUMP( b, 2.0 ), ob * ( 1.0 - 0.45 * fa ), b.r ) * 0.90;
          vec3 cc = whiteAt( vP + vec3( 0.0, 0.0, 1.7 ), BUMP( c, 1.8 ), oc * ( 1.0 - 0.35 * fb ), c.r ) * 0.74;
        #endif
          float wa = fa, wb = fb * ( 1.0 - wa ), wc = fc * ( 1.0 - wa - wb );
          float all = wa + wb + wc;
          vec3 col = ( ca * wa + cb * wb + cc * wc ) / max( all, 0.001 );
          float alpha = all;
          // What is too fine to be a rope hangs between them, more of it the further down.
          float veil = smoothstep( 4.0, 34.0, d ) * 0.74 * smoothstep( 0.0, 0.30, side + ( gulp - 0.42 ) * 0.4 ) * ( 0.55 + 0.9 * c.a );
          col = mix( deep * 0.92, col, all / max( all + veil * ( 1.0 - all ), 0.001 ) );
          alpha = all + veil * ( 1.0 - all );
          // THE TONGUE. Before it tears it is glass: green where you look into it, sky where it turns to the sky.
          float glass = 1.0 - smoothstep( 0.3, 4.4, d + ( a.r - 0.45 ) * 3.4 + ( gulp - 0.42 ) * 8.0 + ( 0.6 - vBed.x ) * 2.4 );
          if ( glass > 0.004 ) {
            vec3 n = normalize( N0 + vec3( ( a.y - 0.5 ) * 1.3, ( a.z - 0.5 ) * 0.5, 0.0 ) );
            float nv = max( dot( n, - e ), 0.0 ), fr = 0.03 + 0.97 * pow( 1.0 - nv, 5.0 );
            float thin = smoothstep( 0.15, 0.85, a.a );
            // Sun from in front goes in, and comes back green from the bubbles in it.
            vec3 body = mix( vec3( 0.050, 0.090, 0.083 ), vec3( 0.24, 0.37, 0.335 ), ( 1.0 - thin ) * 0.55 + 0.35 * smoothstep( 0.0, 3.0, d ) ) * uShadeC * ( 0.55 + 0.75 * sunAt( vP ) * max( dot( n, uSunD ) * 0.5 + 0.5, 0.0 ) );
            vec3 r = reflect( e, n );
            vec3 g = mix( body, skyAt( normalize( vec3( r.x, abs( r.y ) + 0.05, r.z ) ), 3.0 ), clamp( fr, 0.0, 0.8 ) );
            g += uSunC * sunAt( vP ) * pow( max( dot( r, uSunD ), 0.0 ), 90.0 ) * 0.9;
            // The first white: threads, where the rock under the edge has scratched it.
            float thread = smoothstep( 0.50, 0.84, a.r + ( b.r - 0.5 ) * 0.5 + smoothstep( - 2.0, 4.0, d ) * 0.16 - 0.10 * vBed.x );
            g = mix( g, whiteAt( vP, n, 0.9, 0.5 ), thread * 0.85 );
            col = mix( col, g, glass );
            alpha = mix( alpha, smoothstep( 0.0, 0.05, side ), glass );
          }
          // Down at the foot it goes into what it has thrown up.
          alpha *= 1.0 - smoothstep( ${(DROP - 2.6).toFixed(1)}, ${(DROP - 0.3).toFixed(1)}, d + ( a.r - 0.5 ) * 2.0 ) * 0.5;
          if ( alpha < 0.03 ) discard;
          gl_FragColor = vec4( col, alpha );
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: true, side: THREE.DoubleSide, fog: true, toneMapped: false,
      // Where it is solid it says so to the upscaler (upscale.js): this is water, do not hold on to it.
      ...(sharp ? { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } : {}),
    }));
    m.name = 'falls-water';
    m.renderOrder = 2;
    m.frustumCulled = false;
    return m;
  }

  /* ------------------------------------------------------------------- the pool */
  function createPool() {
    // A point of the mesh for every square of the simulation, and a rim of long ones beyond: nobody sees those.
    const nx = flow.nx, nz = flow.nz, X = [-46], Z = [-96];
    for (let i = 0; i <= nx; i++) X.push(POOL.x0 + (i / nx) * wide);
    for (let j = 0; j <= nz; j++) Z.push(POOL.z0 + (j / nz) * deep);
    X.push(46); Z.push(12);
    const blunt = Math.max(2, 0.4 + Math.log2(maps.tex.foam.image.width * (wide / nx) / 3.1)).toFixed(2);
    const P = new Float32Array(X.length * Z.length * 3), I = new Uint32Array((X.length - 1) * (Z.length - 1) * 6);
    Z.forEach((z, j) => X.forEach((x, i) => { const k = (j * X.length + i) * 3; P[k] = x; P[k + 1] = -DROP; P[k + 2] = z; }));
    let q = 0;
    for (let j = 0; j < Z.length - 1; j++) for (let i = 0; i < X.length - 1; i++) { const a = j * X.length + i, b = a + X.length; I[q++] = a; I[q++] = b; I[q++] = a + 1; I[q++] = b; I[q++] = b + 1; I[q++] = a + 1; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: 'falls-pool',
      uniforms: { ...fog(), ...SKY, ...light, ...basin, tFall: { value: maps.tex.fall } },
      vertexShader: /* glsl */`
        uniform sampler2D tSwell; uniform sampler2D tRun; uniform sampler2D tFoam; uniform vec4 uPool; uniform float uT;
        varying vec3 vP; varying vec3 vE;
        #include <fog_pars_vertex>
        ${ADRIFT}
        void main() {
          vec3 p = position;
          vec2 at = ( p.xz - uPool.xy ) * uPool.zw;
          vec4 s = textureLod( tSwell, at, 0.0 ), r = textureLod( tRun, at, 0.0 );
          float inside = step( 0.0, at.x ) * step( at.x, 1.0 ) * step( 0.0, at.y ) * step( at.y, 1.0 );
          vec2 run = ( r.xy - 0.5 ) * 8.0;
          float h = ( s.x * 255.0 * 256.0 + s.w * 255.0 ) / 65535.0;
          p.y += ( h * 3.0 - 1.0 ) * inside;
          // Water full of air stands up in heaps, and the heaps go with the current.
          vec4 t = adrift( p.xz, run );
          // Looked up as coarsely as the mesh is: a corner of it that stood on one bubble was a splinter of ice.
          float a = textureLod( tFoam, t.xy / 3.1, ${blunt} ).r, b = textureLod( tFoam, t.zw / 3.1 + 0.37, ${blunt} ).r;
          float w = driftMix();
          p.y += ( mix( a, b, w ) - 0.45 ) * 1.05 * r.z * r.z * inside;
          vP = p;
          vec4 q = modelMatrix * vec4( p, 1.0 ); vE = q.xyz - cameraPosition;
          vec4 mvPosition = viewMatrix * q; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vP; varying vec3 vE;
        uniform sampler2D tSwell; uniform sampler2D tRun; uniform sampler2D tFoam; uniform sampler2D tFall; uniform sampler2D tNoise; uniform sampler2D tRock; uniform vec4 uPool;
        uniform sampler2D tGorge; uniform mat4 uGorge; uniform float uSeen;
        #include <fog_pars_fragment>
        ${WET_LIGHT}
        ${ADRIFT}
        // WHAT STANDS OVER IT. Down here the sky is a slot and most of what the water mirrors is
        // wet rock, with the fall itself hanging white at the end of it.
        vec3 gorgeAt( vec3 p, vec3 r ) {
          float tx = ( ( r.x > 0.0 ? 19.0 : - 19.0 ) - p.x ) / ( abs( r.x ) < 0.001 ? 0.001 : r.x ), tz = r.z > 0.001 ? ( - 1.0 - p.z ) / r.z : 999.0;
          float t = clamp( min( tx, tz ), 0.0, 400.0 );
          vec3 q = p + r * t;
          float up = ( q.y + ${DROP.toFixed(1)} ) / ${DROP.toFixed(1)}, back = step( tz, tx );
          vec2 w = back > 0.5 ? q.xy : q.zy;
          float n = texture2D( tNoise, w * vec2( 0.021, 0.055 ) ).a;
        #ifdef LEAN
          float m = n;
        #else
          float m = texture2D( tNoise, w * vec2( 0.11, 0.19 ) ).a;
        #endif
          vec3 rock = mix( vec3( 0.050, 0.046, 0.040 ), vec3( 0.25, 0.21, 0.17 ), smoothstep( 0.25, 0.85, n * 0.65 + m * 0.35 ) ) * uShadeC * ( 0.45 + 0.35 * up + 0.9 * sunAt( q ) );
          float white = back * ( 1.0 - smoothstep( 5.2, 8.2, abs( q.x ) + ( n - 0.5 ) * 2.0 ) );
          rock = mix( rock, uShadeC * 0.86 + uSunC * 0.25 * sunAt( q ), white * 0.92 );
          // Spray in the way of it.
          rock = mix( rock, uShadeC * 0.72, back * 0.5 * exp( - up * 6.0 ) );
          float rim = smoothstep( 0.98, 1.10, up + ( n - 0.5 ) * 0.14 );
          if ( rim > 0.001 ) rock = mix( rock, skyAt( normalize( r ), 2.5 ), rim );
          // That is the gist of it, and all the smallest phones get. Everybody else has the portrait.
          if ( uSeen > 0.0 ) {
            vec4 c = uGorge * vec4( p + r * min( t, 70.0 ), 1.0 ); vec2 uv = c.xy / max( c.w, 0.01 ), o = smoothstep( vec2( 0.0 ), vec2( 0.12 ), uv ) * smoothstep( vec2( 0.0 ), vec2( 0.12 ), 1.0 - uv );
            rock = mix( rock, texture2D( tGorge, uv, 0.8 ).rgb, uSeen * step( 0.01, c.w ) * o.x * o.y );
          }
          return rock;
        }
        void main() {
          vec2 at = ( vP.xz - uPool.xy ) * uPool.zw;
          vec4 s = texture2D( tSwell, at ), r = texture2D( tRun, at );
          vec3 e = normalize( vE );
          float far = length( vE );
          vec2 run = ( r.xy - 0.5 ) * 8.0, slope = ( s.yz - 0.5 ) * 3.0;
          vec4 t = adrift( vP.xz, run ); float w = driftMix();
          vec4 a = texture2D( tFoam, t.xy / 3.1 ), b = texture2D( tFoam, t.zw / 3.1 + 0.37 );
          vec4 a2 = texture2D( tFoam, t.xy / 7.3 + 0.2 ), b2 = texture2D( tFoam, t.zw / 7.3 + 0.61 );
          vec4 f = mix( a, b, w ), f2 = mix( a2, b2, w );
          f.gba = ( f.gba - 0.5 ) * mix( 1.0, 1.35, 1.0 - abs( w * 2.0 - 1.0 ) ) + 0.5;      // two pictures laid over each other are flatter than one
          // Stone is how far off? The picture says so in metres, less than nothing inside it.
          float shore = texture2D( tRock, at ).r * 8.0 - 2.0;
          // FOAM. Where there is plenty it is a skin; as it wears thin it opens into a net, and then into threads.
          float much = r.z, air = r.w;
          float lap = ( 1.0 - smoothstep( 0.0, 0.25 + 0.75 * f.r, shore ) ) * ( 0.34 + 0.7 * smoothstep( 0.18, 0.70, f.r * 0.5 + f2.r * 0.5 ) );
        #ifdef LEAN
          float patchy = f2.r;
        #else
          float patchy = mix( texture2D( tFoam, t.xy / 17.0 + 0.4 ).r, texture2D( tFoam, t.zw / 17.0 + 0.1 ).r, w );
        #endif
          // What the fall has beaten up drifts about for a long time after: threads and rags of it all over the quiet water.
          much = max( max( much, lap ), smoothstep( 0.30, 0.62, patchy ) * 0.44 );
          float net = f.g * 0.58 + f2.g * 0.42 + ( f.r - 0.5 ) * 0.35;
          float foam = smoothstep( 1.02 - much * 1.02, 1.32 - much * 0.86, net + 0.10 );
        #ifndef LEAN
          float near = 1.0 - smoothstep( 4.0, 16.0, far );
          float fizz = near > 0.0 ? ( mix( texture2D( tFoam, t.xy / 0.83 ).r, texture2D( tFoam, t.zw / 0.83 + 0.2 ).r, w ) - 0.45 ) * near : 0.0;
          f.r = clamp( f.r + fizz * 0.55, 0.0, 1.0 );
        #endif
          float thick = smoothstep( 0.62, 1.12, much + ( f2.r - 0.5 ) * 0.55 + ( patchy - 0.45 ) * 0.9 );
          // Even there it is not all white: between the heaps you see down into the green.
          foam = max( foam * ( 0.72 + 0.28 * thick ), thick * ( 0.50 + 0.62 * smoothstep( 0.12, 0.50, f.r * 0.7 + f2.r * 0.35 ) ) );
          foam = min( foam, 1.0 );
          // WHICH WAY IT FACES: the swell, the small waves on it, and the heaps.
        #ifdef LEAN
          vec2 m1 = mix( texture2D( tNoise, t.xy * 0.27 ).rg, texture2D( tNoise, t.zw * 0.27 + 0.5 ).rg, w ) - 0.5, m2 = m1;
        #else
          vec2 m1 = mix( texture2D( tNoise, t.xy * 0.43 ).rg, texture2D( tNoise, t.zw * 0.43 + 0.5 ).rg, w ) - 0.5, m2 = mix( texture2D( tNoise, t.yx * 0.16 + uT * 0.02 ).rg, texture2D( tNoise, t.wz * 0.16 + 0.3 ).rg, w ) - 0.5;
        #endif
          float wild = 0.20 + 0.75 * smoothstep( 0.05, 0.9, much + air * 0.5 );
          vec2 fine = ( m1 * 0.9 + m2 * 0.9 ) * wild;
          vec3 n = normalize( vec3( - slope.x - fine.x, 1.0, - slope.y - fine.y ) );
          vec3 nw = normalize( vec3( - slope.x + ( f.b - 0.5 ) * 2.2 + ( f2.b - 0.5 ) * 1.1, 1.0, - slope.y + ( f.a - 0.5 ) * 2.2 + ( f2.a - 0.5 ) * 1.1 ) );
          // THE WATER. Clear and green where it is quiet, milk where there is air in it, the bed where it is shallow.
          float nv = max( dot( n, - e ), 0.02 ), fr = 0.02 + 0.98 * pow( 1.0 - nv, 5.0 );
          float down = max( shore, 0.0 ) * 1.5 + 0.06;
          vec3 look = refract( e, n, 0.752 );
          float through = down / max( - look.y, 0.25 );
          vec2 floorAt = vP.xz + look.xz * through;
        #ifdef LEAN
          float st = texture2D( tNoise, floorAt * 0.5 ).a;
        #else
          float st = texture2D( tNoise, floorAt * 0.31 ).a * 0.6 + texture2D( tNoise, floorAt * 1.05 ).a * 0.4;
        #endif
          vec3 bed = mix( vec3( 0.10, 0.092, 0.068 ), vec3( 0.29, 0.255, 0.18 ), smoothstep( 0.15, 0.95, st ) ) * uShadeC;
          vec3 pass = exp( - through * vec3( 0.95, 0.26, 0.36 ) );
          vec3 dark = vec3( 0.042, 0.142, 0.116 ), jade = vec3( 0.27, 0.47, 0.43 );
          float milk = clamp( air * 1.05 + much * 0.25, 0.0, 1.0 );
          vec3 body = mix( dark, jade, milk * ( 0.75 + 0.5 * ( f2.r - 0.4 ) ) ) * uShadeC;
          bed *= pass;
          vec3 wet = bed * ( 1.0 - milk * 0.8 ) + body * ( 1.0 - pass * ( 1.0 - milk * 0.8 ) );
          // Light gets in at the back of a wave and comes out green at the front of it.
          float crest = clamp( vP.y + ${DROP.toFixed(1)} - 0.10, 0.0, 0.8 );
          wet += vec3( 0.05, 0.19, 0.145 ) * uShadeC * crest * ( 0.35 + 0.65 * pow( 1.0 - nv, 2.0 ) ) * 1.5;
          vec3 rr = reflect( e, n ); rr.y = abs( rr.y ) + 0.01;
          vec3 col = mix( wet, gorgeAt( vP, rr ), clamp( fr, 0.0, 0.92 ) );
          // And the white. The creases between the heaps are deep, and as blue as the light down here.
          float open = clamp( 0.16 + f.r * 0.85 + ( f2.r - 0.45 ) * 0.5 + crest * 0.25, 0.0, 1.0 );
          vec3 white = whiteAt( vP, nw, mix( 0.85, open, thick ), 0.8 );
          white = mix( white, white * vec3( 0.80, 0.93, 0.92 ), ( 1.0 - open ) * 0.7 );
          col = mix( col, white, foam * mix( 0.80, 1.0, thick ) );
          gl_FragColor = vec4( col, 1.0 );
          #include <fog_fragment>
        }`,
      fog: true, toneMapped: false,
      ...(sharp ? { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor } : {}),
    }));
    m.name = 'falls-pool';
    m.renderOrder = -0.4;        // before the rock: what is under water need not be worked out
    m.frustumCulled = false;
    return m;
  }

  /* ------------------------------------------------- what the chip is told of it */
  const rock = new THREE.DataTexture(new Uint8Array(flow.nx * flow.nz), flow.nx, flow.nz, THREE.RedFormat);
  rock.minFilter = rock.magFilter = THREE.LinearFilter;
  rock.unpackAlignment = 1;
  basin.tRock.value = rock;
  const byte = (v) => (v <= 0 ? 0 : v >= 255 ? 255 : v) | 0;
  function tell() {
    const { h, foam, air, vx, vz, nx, nz, dx } = flow, a = tSwell.image.data, b = tRun.image.data, k2 = 255 / (3 * 2 * dx);
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
      const q = k * 4, l = i > 0 ? k - 1 : k, r = i < nx - 1 ? k + 1 : k, u = j > 0 ? k - nx : k, d = j < nz - 1 ? k + nx : k;
      // The height takes two: one alone goes up in steps you can see on the back of a wave.
      const y = Math.max(0, Math.min(65535, ((h[k] + 1) / 3) * 65535)) | 0;
      a[q] = y >> 8; a[q + 3] = y & 255;
      a[q + 1] = byte((h[r] - h[l]) * k2 + 127.5); a[q + 2] = byte((h[d] - h[u]) * k2 + 127.5);
      b[q] = byte(vx[k] * 31.875 + 127.5); b[q + 1] = byte(vz[k] * 31.875 + 127.5); b[q + 2] = byte(foam[k] * 255); b[q + 3] = byte(air[k] * 255);
    }
    tSwell.needsUpdate = tRun.needsUpdate = true;
  }

  /* ------------------------------------------------------- the gorge, as the water sees it */
  // One picture of it, taken from the middle of the pool while the camera is still looking at the
  // lip. Nothing in it moves but the fall, and no wave down here lies still long enough to tell.
  const portrait = lean ? null : new THREE.WebGLRenderTarget(384, 384, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const eye = new THREE.PerspectiveCamera(128, 1, 0.4, 400);
  let waited = -1;
  if (portrait) { portrait.isXRRenderTarget = true; basin.tGorge.value = portrait.texture; }      // finished colours, as mirror.js has them
  function look() {
    const scene = ctx.engine.scene, set = group.parent, off = [pool, ...spray.loose];
    for (const o of scene.children) if (o.visible && !o.isLight && o.name !== 'sky' && o !== root(set)) off.push(o);
    const was = off.map((o) => o.visible), target = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate, lift = set.getWorldPosition(new THREE.Vector3());
    off.forEach((o) => { o.visible = false; });
    eye.position.set(1, -DROP + 1.0, -13).add(lift);
    eye.lookAt(lift.x + 3.5, lift.y - DROP + 10, lift.z + 1);
    eye.updateMatrixWorld();
    renderer.shadowMap.autoUpdate = false;
    try {
      renderer.setRenderTarget(portrait);
      renderer.clear();
      renderer.render(scene, eye);
      basin.uGorge.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse).multiply(new THREE.Matrix4().makeTranslation(lift.x, lift.y, lift.z));
      basin.uSeen.value = 1;
    } catch { basin.uSeen.value = 0; } finally {
      renderer.setRenderTarget(target);
      renderer.shadowMap.autoUpdate = shadows;
      off.forEach((o, i) => { o.visible = was[i]; });
    }
  }
  const root = (o) => { while (o.parent && !o.parent.isScene) o = o.parent; return o; };

  /* ------------------------------------------------------- made ready in the forest */
  const _m = new THREE.Matrix4(), _one = new THREE.Matrix4(), _v = new THREE.Vector3();
  /** Every triangle of rock that comes anywhere near the water, in the set's own space. */
  function* triangles() {
    const t = new Float32Array(9);
    let n = 0;
    for (const o of stands) {
      o.updateMatrix();
      const g = o.geometry, pos = g.attributes.position, idx = g.index, count = idx ? idx.count : pos.count;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const copies = o.isInstancedMesh ? o.count : 1;
      for (let c = 0; c < copies; c++) {
        _m.copy(o.matrix);
        for (let up = o.parent; up && up !== group.parent; up = up.parent) { up.updateMatrix(); _m.premultiply(up.matrix); }
        if (o.isInstancedMesh) { o.getMatrixAt(c, _one); _m.multiply(_one); }
        const s = _v.copy(g.boundingSphere.center).applyMatrix4(_m), R = g.boundingSphere.radius * _m.getMaxScaleOnAxis();
        if (s.y - R > -DROP || s.y + R < -DROP || s.z + R < POOL.z0 - 2) continue;
        for (let i = 0; i + 2 < count; i += 3) {
          for (let k = 0; k < 3; k++) { _v.fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(_m); t[k * 3] = _v.x; t[k * 3 + 1] = _v.y; t[k * 3 + 2] = _v.z; }
          yield t;
          if (++n % 900 === 0) yield null;
        }
      }
    }
  }
  let stats = null, stands = [], hurry = false;
  function mapRock() {
    for (let k = 0; k < rock.image.data.length; k++) rock.image.data[k] = byte(((flow.sd[k] + 2) / 8) * 255);
    rock.needsUpdate = true;
  }
  function* getReady() {
    stands = rocks();
    stats = yield* flow.find(triangles, -DROP);
    mapRock();
    yield;
    // It has been coming down here for ten thousand years. Ten seconds will do.
    for (let i = 0; i < (lean ? 200 : 330) && !(hurry && i > 40); i++) { flow.step(1 / 30); yield; }
    tell();
    if (hurry || shown) return;
    yield;
    // And over to the graphics chip with all of it, one thing at a time, in a picture of four dots that is
    // thrown away. Left to the moment the shot begins, it all goes across in that one frame.
    shown = true;
    const tiny = new THREE.WebGLRenderTarget(4, 4), plain = new THREE.MeshBasicMaterial({ colorWrite: false }), hall = new THREE.Scene(), eye2 = new THREE.PerspectiveCamera();
    for (const m of [fall, pool, ...spray.meshes]) {
      const d = new THREE.Mesh(m.geometry, plain), was = renderer.getRenderTarget();
      d.frustumCulled = false;
      hall.add(d);
      renderer.setRenderTarget(tiny);
      renderer.render(hall, eye2);
      renderer.setRenderTarget(was);
      hall.remove(d);
      yield;
    }
    for (const t of [rock, tSwell, tRun]) { renderer.initTexture(t); yield; }
    tiny.dispose();
    plain.dispose();
  }
  let work = getReady(), ready = false, sent = false, later = null, shown = false;
  /** What it was before other rock came, for as long as it is not done with that. */
  let before = null;
  const done = () => { work = before = null; ready = true; if (found) found(stands); };

  const api = {
    group, flow, maps, spray,
    /** Called all the way through the forest: a little of what has to be ready each time. */
    prepare(ms) {
      if (!sent) { sent = true; maps.fetch().then((g) => { later = g; }, () => {}); }
      // Other rock than last time, because it has only now arrived: round that, then, and not round what was there.
      if (stands.length && rocks() !== stands) { if (ready) before = { flow: flow.keep(), stands, stats }; work = getReady(); ready = false; }
      const end = performance.now() + ms;
      while (work && performance.now() < end) if (work.next().done) done();
      if (!work && later && later.next().done) later = null;
      return !work && !later;
    },
    /** The shot begins. Nobody waits at the edge: if it is half way through with new rock, it is as it was, and the old walls stand. */
    begin() {
      if (work && before) { flow.put(before.flow); ({ stands, stats } = before); mapRock(); tell(); done(); }
      hurry = true;
      while (work) if (work.next().done) done();
      hurry = false; waited = 0; basin.uSeen.value = 0;
    },
    /** On by `dt` of the water's own seconds. */
    run(dt) {
      if (dt <= 0) return;
      for (let left = Math.min(dt, 0.08); left > 1e-5;) { const s = Math.min(left, 1 / 30); flow.step(s); left -= s; }
      tell();
      if (portrait && waited >= 0 && (waited += dt) > 0.5) { waited = -1; look(); }
    },
    light(L) {
      // What is not in the sun has only the sky over the gorge, and that is the blue end of whatever the
      // sky is doing: an evening's red is all in the sun, and white water painted with it is mud.
      const t = SKY.skyTint.value, g = 0.21 * t.x + 0.72 * t.y + 0.07 * t.z, c = 0.68 * Math.min(1, 6 * Math.abs(t.x - t.z)), k = uLight.value * (1 + 0.28 * c);
      const even = (v, to) => v + (g * to - v) * c;
      light.uSunC.value.set(L.sun.r, L.sun.g, L.sun.b).multiplyScalar(0.80 + 0.55 * c);
      light.uShadeC.value.set(even(t.x, 0.96), 1.035 * even(t.y, 1.0), 1.05 * even(t.z, 1.10)).multiplyScalar(k);
    },
    splash: {
      // On the widest squares it would knock a hole in the pool, with the foot of the boulder bare at the bottom of it.
      hit(x, y, z, big) { flow.hit(x, z, lean ? big * 0.55 : big); spray.hit(x, y, z, big); },
      run(dt) { spray.fly(dt); },
      off() { spray.off(); },
    },
    /** Height of the water there, over -DROP. */
    heightAt: flow.heightAt,
    debug: () => ({ ready, stats, real: maps.real(), cells: flow.nx * flow.nz, built, left: !!work, portrait }),
  };
  const built = performance.now() - began;
  group.userData.water = api;          // for the suites, and for nobody else
  return api;
}
