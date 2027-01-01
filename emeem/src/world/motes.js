import * as THREE from 'three';
import { SKY } from '../engine/atmosphere.js';
import { WIND_PARS, WIND_DIR } from '../engine/matter.js';
import { FIELD, FIELD_PARS } from './ground.js';

/**
 * world/motes.js - what hangs in the air, and what feet kick up.
 *
 * Air you cannot see has no depth. Each place gives it something of its own:
 *
 *   forest    pollen, bright only where a sunbeam finds it, and falling leaves
 *   mountain  spindrift racing low over the stones, on the wind
 *   beach     sand on the move at ankle height, and salt spray
 *   city      ash, scraps of paper, and steam rising out of the street
 *   the lake  mist lying on the water
 *
 * Two draw calls in all. Like the rain, every mote owns a place in a box that
 * travels with the camera and wraps, so nothing is simulated and nothing is
 * uploaded; the puffs are a ring of sixty that are written once when they start.
 *
 * Everything here is thin, small or low. The run is read by silhouettes, and
 * nothing in the air may ever stand between you and one of them.
 */
const BOX = 30;
const MOST = 460;
const COUNT = [0, 130, 270, MOST];      // by quality tier
const PUFFS = 60;

const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  return g;
};

/** Lit by the same sun and sky as the ground, and faded into the same haze. */
const LIT_OUT = /* glsl */`
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          float fd = length( vFogDir );
          float ff = smoothstep( fogNear, fogFar, fd );
          gl_FragColor.a *= 1.0 - ff;
        #endif`;

export function createMotes(tier = 2) {
  const shared = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    ...SKY,
    ...FIELD,
    uSunC: { value: new THREE.Color(1, 1, 1) },
    uAmb: { value: new THREE.Color(0.3, 0.3, 0.3) },
  };

  /* ---------------------------------------------------------------- the air */
  const geo = quad();
  const a = new Float32Array(MOST * 4);
  let seed = 4711;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < a.length; i++) a[i] = rnd();
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(a, 4));
  geo.instanceCount = COUNT[tier] || 0;
  const uniforms = {
    ...shared,
    uAt: { value: new THREE.Vector2() },
    uMix: { value: new THREE.Vector4(1, 0, 0, 0) },      // how much of each place this is
    uStill: { value: 1 },                                // rain washes the air clean
  };
  const air = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    name: 'motes', uniforms, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec4 aSeed;
      uniform vec2 uAt;
      uniform vec4 uMix;
      uniform vec3 uSunC, uAmb;
      uniform vec4 uCloud, uMatter;
      uniform vec2 uSlant;
      uniform float uStill;
      varying vec2 vQ;
      varying vec4 vCol;
      varying float vKind, vY, vRnd;
      #include <fog_pars_vertex>
      ${WIND_PARS}
      ${FIELD_PARS}
      void main() {
        float r1 = fract( aSeed.x * 91.7 + aSeed.w * 13.3 ), r2 = fract( aSeed.y * 57.1 + aSeed.w * 7.9 ), r3 = fract( aSeed.z * 73.3 + aSeed.w * 3.7 );
        float t = uTime;
        // Which place does this one belong to? At a boundary they change over a few at a time.
        int place = aSeed.w < uMix.x ? 0 : aSeed.w < uMix.x + uMix.y ? 1 : aSeed.w < uMix.x + uMix.y + uMix.z ? 2 : 3;
        vec2 go = WIND * 0.35;        // metres a second along the ground
        float rise = 0.05, high = 5.0, low = 0.15, bunch = 1.0;
        vec2 size = vec2( 0.02 );
        vec3 col = vec3( 1.0 );
        float alpha = 0.8, spin = 0.0, kind = 0.0, along = 0.0, lamp = 0.0, soft = 0.0;
        if ( place == 0 ) {
          if ( r1 < 0.55 ) { size *= 1.5 + 1.6 * r2; col = vec3( 1.9, 1.7, 1.05 ); alpha = 1.0; lamp = 1.0; high = 3.6; }
          else { kind = 1.0; size = vec2( 0.085, 0.130 ) * ( 0.8 + 0.6 * r2 ); go = WIND * ( 0.7 + r3 * 0.6 ); rise = - 0.55 - 0.45 * r2; high = 5.5; low = 0.03; spin = 1.0;
            col = mix( vec3( 0.74, 0.30, 0.05 ), vec3( 0.86, 0.68, 0.10 ), r3 ); alpha = 1.0; }
        } else if ( place == 1 ) {
          go = WIND * ( 5.5 + 3.5 * r2 ); rise = 0.0; high = 1.5; bunch = 2.6; low = 0.03; along = 1.0; kind = 2.0;
          col = vec3( 0.92, 0.95, 1.0 );
          // Short, and no more than half there: a long bright one is a scratch on the lens.
          if ( r1 < 0.72 ) { size = vec2( 0.20 + 0.18 * r3, 0.024 ); alpha = 0.42; }
          else { size = vec2( 2.6 + 1.8 * r3, 0.42 ); kind = 3.0; alpha = 0.42; soft = 0.22; low = 0.10; high = 0.7; }
        } else if ( place == 2 ) {
          go = WIND * ( 4.6 + 3.0 * r2 ); rise = 0.0; high = 0.55; bunch = 2.0; low = 0.02; along = 1.0; kind = 2.0;
          col = vec3( 0.86, 0.68, 0.44 );
          if ( r1 < 0.60 ) { size = vec2( 0.17 + 0.14 * r3, 0.021 ); alpha = 0.45; }
          else if ( r1 < 0.86 ) { size = vec2( 3.0 + 2.0 * r3, 0.30 ); kind = 3.0; alpha = 0.46; soft = 0.16; low = 0.08; high = 0.35; }
          else { size = vec2( 0.030 ); kind = 0.0; along = 0.0; go = WIND * 1.6; rise = - 0.25; high = 3.4; bunch = 1.0; col = vec3( 1.0 ); alpha = 0.7; lamp = 0.6; }
        } else {
          if ( r1 < 0.70 ) { size = vec2( 0.028 + 0.030 * r2 ); kind = 1.0; go = WIND * ( 0.5 + r3 * 0.5 ); rise = - 0.22 - 0.16 * r2; high = 6.0; low = 0.02; spin = 1.0; col = vec3( 0.40 + 0.25 * r3 ); alpha = 0.9; }
          else if ( r1 < 0.76 ) { size = vec2( 0.11, 0.16 ) * ( 0.7 + 0.8 * r3 ); kind = 4.0; go = WIND * ( 1.1 + 0.9 * r2 ); rise = 0.0; high = 0.5; bunch = 2.0; low = 0.09; spin = 1.0; col = mix( vec3( 0.30, 0.27, 0.22 ), vec3( 0.60, 0.58, 0.52 ), r2 ); alpha = 1.0; }
          else { size = vec2( 1.5, 2.4 ) * ( 0.8 + 0.5 * r2 ); kind = 3.0; go = WIND * 0.35; rise = 0.55; high = 4.2; low = 0.2; col = vec3( 0.80, 0.82, 0.86 ); alpha = 0.34; soft = 0.9; }
        }
        vec2 box = vec2( ${BOX}.0 );
        vec2 at = mod( aSeed.xz * box + go * t - uAt, box ) - box * 0.5;
        // The lake breathes. A few leave whatever they were doing and lie on it.
        vec2 w0 = at + uAt;
        float lake = lakeField( w0 );
        if ( r3 > 0.86 && lake > 1.5 ) {
          size = vec2( 7.0 + 4.0 * r2, 0.9 ); kind = 3.0; go = WIND * 0.35; along = 0.0; spin = 0.0; rise = 0.0; high = 0.5; low = 0.45; bunch = 1.0; lamp = 0.0; soft = 0.6;
          col = vec3( 0.86, 0.90, 0.95 ); alpha = 0.32 * smoothstep( 1.5, 6.0, lake );
          at = mod( aSeed.xz * box + go * t - uAt, box ) - box * 0.5;
        } else if ( lake > 0.0 && place != 0 && kind > 1.5 ) alpha = 0.0;
        float y = fract( aSeed.y + rise * t / high );
        float life = smoothstep( 0.0, 0.12, y ) * ( 1.0 - smoothstep( 0.82, 1.0, y ) );
        if ( rise == 0.0 ) life = 1.0;
        y = pow( y, bunch ) * high + low;
        vec3 w = vec3( at.x + uAt.x, y, at.y + uAt.y );
        float gust = gustAt( w.xz );
        w.x += sin( t * ( 0.6 + r2 ) + r1 * 40.0 ) * 0.28 * ( 1.0 - along );
        w.z += cos( t * ( 0.5 + r3 ) + r2 * 40.0 ) * 0.28 * ( 1.0 - along );
        // A gust picks up what lies about, unless the rain has stuck it down.
        if ( along > 0.5 ) alpha *= uStill < 0.5 ? 0.0 : 0.35 + 1.1 * gust;
        if ( kind > 3.5 ) w.y += abs( sin( t * 2.3 + r3 * 30.0 ) ) * ( 0.10 + 0.7 * gust );

        vec3 v = cameraPosition - w;
        float far = length( v );
        v /= far;
        vec3 X, Y;
        if ( spin > 0.5 ) {
          // Tumbling: two axes that turn at their own speeds.
          float a1 = t * ( 1.4 + r1 * 2.0 ) + r2 * 40.0, a2 = t * ( 0.9 + r3 * 1.6 ) + r1 * 40.0;
          X = vec3( cos( a1 ), sin( a1 ) * 0.5, sin( a1 ) );
          Y = normalize( cross( X, vec3( sin( a2 ), cos( a2 ), 0.4 ) ) );
          X = normalize( X );
        } else if ( along > 0.5 ) { X = vec3( WIND.x, 0.0, WIND.y ); Y = normalize( cross( v, X ) ); if ( Y.y < 0.0 ) Y = - Y; }
        else { X = normalize( vec3( v.z, 0.0, - v.x ) ); Y = kind > 2.5 ? vec3( 0.0, 1.0, 0.0 ) : cross( v, X ); }
        // Pollen far off would be thinner than a pixel, and gone.
        if ( kind < 0.5 ) size *= max( 1.0, far / 6.0 );
        vec3 p = w + X * position.x * size.x + Y * position.y * size.y;
        vY = soft > 0.0 ? p.y / soft : 9.0;
        vQ = position.xy * 2.0;
        vKind = kind;
        vRnd = r1;

        // The light where it is: the same clouds and the same roof of branches.
        vec2 lp = w.xz - uSlant * w.y;
        float sun = 1.0 - uMatter.y * smoothstep( 0.52, 0.72, textureLod( tNoise, lp * uCloud.z - uCloud.xy, 0.0 ).b );
        if ( uCloud.w > 0.01 ) { vec2 c = textureLod( tNoise, lp * 0.043 + sin( uWind.w * vec2( 0.31, 0.23 ) ) * 0.004, 0.0 ).ba; sun *= 1.0 - uCloud.w * ( 1.0 - smoothstep( 0.40, 0.60, c.x * 0.42 + c.y * 0.58 ) ); }
        // Dust is brightest seen against the light, but it never goes out.
        vec3 lit = uAmb + uSunC * sun * mix( 0.32, 0.62, lamp );
        alpha *= mix( 1.0, 0.10 + 0.90 * sun, lamp );
        vCol = vec4( col * lit, alpha * life );
        // Not in your face, and not a hard edge at the rim of the box.
        float rim = max( abs( at.x ), abs( at.y ) ) / ( ${BOX}.0 * 0.5 );
        vCol.a *= smoothstep( 0.8 + size.x * 0.5, 2.0 + size.x * 1.2, far ) * ( 1.0 - smoothstep( 0.80, 0.99, rim ) ) * uStill;
        vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        // Smaller than a pixel is not smaller, only fainter; so stop it there.
        if ( vCol.a < 0.004 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vQ;
      varying vec4 vCol;
      varying float vKind, vY, vRnd;
      uniform sampler2D tNoise;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float r2 = dot( vQ, vQ ), a;
        vec3 c = vCol.rgb;
        if ( vKind < 0.5 ) a = exp( - r2 * 3.2 ) - 0.04;
        else if ( vKind < 1.5 ) {
          // A leaf: two arcs that meet in a point, and a rib.
          a = step( abs( vQ.x ), ( 1.0 - vQ.y * vQ.y ) * ( 0.62 + 0.2 * vRnd ) );
          c *= 0.80 + 0.45 * smoothstep( 0.0, 0.25, abs( vQ.x ) ) - 0.15 * step( vQ.x, 0.0 );
        } else if ( vKind < 2.5 ) a = ( 1.0 - vQ.x * vQ.x ) * ( 1.0 - abs( vQ.y ) );
        else if ( vKind < 3.5 ) {
          // Vapour: a soft patch with the noise eaten out of it.
          float n = texture2D( tNoise, vQ * 0.09 + vRnd * 7.0 + vec2( vQ.y * 0.03, - vY * 0.01 ) ).a;
          a = max( 1.0 - r2, 0.0 );
          a = a * a * smoothstep( 0.15, 0.85, n * 0.7 + a * 0.5 );
        } else { a = 1.0; c *= 0.82 + 0.22 * step( vQ.x * 0.7, vQ.y ); }
        a *= vCol.a * smoothstep( 0.0, 1.0, vY );
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( c, a );
        ${LIT_OUT}
      }`,
  }));
  air.name = 'motes';
  air.frustumCulled = false;
  air.matrixAutoUpdate = false;
  air.renderOrder = 40;

  /* ------------------------------------------------------------- the puffs */
  const pg = quad();
  const born = new Float32Array(PUFFS * 4).fill(-99);    // x, y, z, when
  const kind = new Float32Array(PUFFS * 4);              // vx, vz, size, wet
  const tint = new Float32Array(PUFFS * 4);              // r, g, b, strength
  const A = [born, kind, tint].map((d) => { const b = new THREE.InstancedBufferAttribute(d, 4); b.setUsage(THREE.DynamicDrawUsage); return b; });
  pg.setAttribute('aBorn', A[0]);
  pg.setAttribute('aKind', A[1]);
  pg.setAttribute('aTint', A[2]);
  pg.instanceCount = PUFFS;
  const puffs = new THREE.Mesh(pg, new THREE.ShaderMaterial({
    name: 'puffs', uniforms: { ...shared, uNow: { value: 0 } }, transparent: true, depthWrite: false, fog: true,
    vertexShader: /* glsl */`
      attribute vec4 aBorn, aKind, aTint;
      uniform float uNow;
      uniform vec3 uSunC, uAmb;
      varying vec2 vQ;
      varying vec4 vCol;
      varying float vY, vRnd, vWet;
      #include <fog_pars_vertex>
      void main() {
        float rnd = fract( aBorn.x * 13.7 + aBorn.z * 7.3 + aBorn.w * 3.1 );
        float life = mix( 0.95, 0.42, aKind.w );
        float k = ( uNow - aBorn.w ) / life;
        vec3 w = aBorn.xyz;
        // Thrown up and out, then hung there: fast at first and slower and slower.
        float e = 1.0 - exp( - 3.2 * k );
        w.xz += aKind.xy * e * 0.55;
        w.y += mix( 0.10 + 0.22 * e, ( 0.9 * k - 0.9 * k * k ) * 0.9, aKind.w ) * ( 0.7 + aKind.z );
        float s = aKind.z * mix( 0.35 + 1.25 * e, 0.30 + 0.35 * k, aKind.w );
        vec3 v = normalize( cameraPosition - w );
        vec3 X = normalize( vec3( v.z, 0.0, - v.x ) );
        vec3 Y = cross( v, X );
        vec3 p = w + ( X * position.x + Y * position.y * 0.72 ) * s;
        vY = p.y / 0.16;
        vQ = position.xy * 2.0;
        vRnd = rnd;
        vWet = aKind.w;
        vCol = vec4( aTint.rgb * ( uAmb + uSunC * 0.34 ), k < 0.0 || k > 1.0 ? 0.0 : aTint.a * pow( max( 1.0 - k, 0.0 ), 1.4 ) * smoothstep( 0.0, 0.08, k ) );
        vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        if ( vCol.a < 0.004 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vQ;
      varying vec4 vCol;
      varying float vY, vRnd, vWet;
      uniform sampler2D tNoise;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float d = max( 1.0 - dot( vQ, vQ ), 0.0 );
        vec4 n = texture2D( tNoise, vQ * mix( 0.13, 0.30, vWet ) + vRnd * 11.0 );
        float a = mix( d * smoothstep( 0.1, 0.8, n.a * 0.65 + d * 0.5 ), d * smoothstep( 0.62, 0.74, n.a ), vWet );
        a *= vCol.a * smoothstep( 0.0, 1.0, vY );
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( vCol.rgb, a );
        ${LIT_OUT}
      }`,
  }));
  puffs.name = 'puffs';
  puffs.frustumCulled = false;
  puffs.matrixAutoUpdate = false;
  puffs.renderOrder = 41;
  puffs.visible = false;

  let on = tier > 0;
  let next = 0;
  let last = -99;
  let now = 0;
  function puff(x, y, z, vx, vz, size, wet, r, g, b, much) {
    const i = next;
    next = (next + 1) % PUFFS;
    born[i * 4] = x; born[i * 4 + 1] = y; born[i * 4 + 2] = z; born[i * 4 + 3] = now;
    kind[i * 4] = vx; kind[i * 4 + 1] = vz; kind[i * 4 + 2] = size; kind[i * 4 + 3] = wet;
    tint[i * 4] = r; tint[i * 4 + 1] = g; tint[i * 4 + 2] = b; tint[i * 4 + 3] = much;
    for (const at of A) at.needsUpdate = true;
    last = now;
  }

  /** Dust in the colour of what it comes off: forest floor, scree, sand, street. */
  const DUST = [[0.42, 0.31, 0.19, 0.62], [0.62, 0.60, 0.56, 0.66], [0.92, 0.75, 0.50, 0.80], [0.52, 0.52, 0.53, 0.42]];
  function kick(x, z, vx, vz, size, much, L) {
    const d = DUST[L.biome] || DUST[0];
    const wet = L.wet > 0.5;
    const n = wet ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const j = Math.random() - 0.5;
      const q = Math.random() - 0.5;
      if (wet) puff(x + j * size * 0.5, 0.02, z + q * size * 0.5, j * 2.4 - vx * 0.05, q * 2.4 - vz * 0.05, size * 0.75, 1, 0.75, 0.80, 0.86, 0.75);
      else puff(x + j * size * 0.6, 0.02, z + q * size * 0.6, j * 1.3 - vx * 0.10 + WIND_DIR.x * 0.4, q * 1.3 - vz * 0.10 + WIND_DIR.y * 0.4, size * (0.8 + 0.5 * Math.random()), 0, d[0], d[1], d[2], d[3] * much);
    }
  }

  const feet = { hand: 0, him: 0, down: true };
  const _t = new THREE.Color();
  return {
    air,
    puffs,
    setTier(level) { geo.instanceCount = COUNT[level] || 0; on = level > 0; },
    /**
     * @param {number} clock seconds, the world's own
     * @param {object} s state, @param {object} L look.js's answer
     * @param {THREE.Vector3} eye camera position, @param {Function} waterAt
     */
    update(dt, clock, s, L, eye, ahead, waterAt) {
      const live = on && !!L && s.phase !== 'falling' && !L.gorge;
      air.visible = live && geo.instanceCount > 0;
      now += dt;
      puffs.visible = live && now - last < 1.2;
      if (!live) return;
      puffs.material.uniforms.uNow.value = now;
      // What a white card lying flat would send back: the same sum the ground does.
      const k = L.sunI * 0.68 / Math.PI;
      shared.uSunC.value.setRGB(L.sun.r * k * 2.2, L.sun.g * k * 2.2, L.sun.b * k * 2.2);
      const c = L.sh[0];
      shared.uAmb.value.copy(_t.setRGB(c.x * 0.40, c.y * 0.40, c.z * 0.40));
      uniforms.uAt.value.set(eye.x + ahead.x * BOX * 0.42, eye.z + ahead.z * BOX * 0.42);
      uniforms.uStill.value = L.wet > 0.5 ? 0.35 : 1;
      const m = uniforms.uMix.value;
      m.set(0, 0, 0, 0);
      m.setComponent(L.biomeA, 1 - L.w01);
      m.setComponent(L.biomeB, m.getComponent(L.biomeB) + L.w01);

      if (s.phase !== 'playing' || dt <= 0) return;
      const p = s.player;
      const v = Math.hypot(p.vel.x, p.vel.z);
      const ground = p.grounded && p.pos.y - (p.groundY || 0) < 0.35 && p.pos.y < 0.6 && !p.boat && waterAt(p.pos.x, p.pos.z) <= 0;
      if (ground && !feet.down) kick(p.pos.x, p.pos.z + 0.1, 0, 0, 0.62, 1.4, L);
      feet.down = ground;
      feet.hand -= dt * (0.4 + v * 0.16);
      if (ground && v > 2.5 && feet.hand <= 0) { feet.hand = 0.24; kick(p.pos.x, p.pos.z + 0.25, p.vel.x, p.vel.z, 0.50, 1, L); }
      const q = s.monster;
      const qv = Math.hypot(q.vel.x, q.vel.z);
      feet.him -= dt * (0.3 + qv * 0.12);
      if (qv > 1.5 && feet.him <= 0 && Math.abs(q.pos.x - eye.x) + Math.abs(q.pos.z - eye.z) < 34 && waterAt(q.pos.x, q.pos.z) <= 0) {
        feet.him = 0.32;
        kick(q.pos.x, q.pos.z, q.vel.x, q.vel.z, 1.05 * (q.scale || 1), 1.1, L);
      }
    },
  };
}
