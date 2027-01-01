import * as THREE from 'three';
import { SKY } from '../engine/atmosphere.js';
import { lakeIndex, waterAt as lakeAt } from './biome.js';
import { lakeFrozen } from '../core/seasons.js';
import { gustAt } from '../engine/matter.js';
import { waterHeight } from './waves.js';

/**
 * world/wakes.js - what you, he and a canoe do to the water.
 *
 * THE MAP. A small picture, seen from straight above, of the twenty-six metres
 * round you: how much higher the water stands than the waves alone would have it,
 * how much lower, how much foam lies there and how churned it is. It is drawn
 * afresh every frame out of a short memory of where everybody has been, and the
 * lake reads it, to be lifted by it and to turn white. So a bow wave is a wave.
 *
 *   arms    Two crests, which leave the bow and go outward at a third of its speed.
 *           That is what makes the V: nobody draws one.
 *   churn   What the hull has gone over: flat, pale, full of air, slow to clear.
 *   marks   Where an oar was pulled out, a palm came down, a ripple left the side of
 *           something lying still. Small, lopsided, and none of them is a circle.
 *
 * THE SPRAY. A ring of cards, each thrown once. Where it is now follows from where
 * it was thrown and how long ago, so the processor writes it once and forgets it.
 *
 * With nobody in the water none of this is drawn, and the lake does not look.
 */
export const MAP = 26;                 // metres across
const SLOTS = 64, MARKS = 40;
/** What a full channel of the map stands for, metres. */
export const LIFT = 0.5;

const pass = (o) => new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false, toneMapped: false, transparent: true, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, ...o,
});
function instanced(geo, names, n) {
  const a = new Float32Array(n * names.length * 4);
  const buf = new THREE.InstancedInterleavedBuffer(a, names.length * 4);
  buf.setUsage(THREE.DynamicDrawUsage);
  names.forEach((name, i) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  geo.instanceCount = n;
  return { a, buf, step: names.length * 4 };
}

export function createWakes(ctx, tier) {
  /** [ice] A frozen lake has no wake, and nobody splashes on it. */
  const waterAt = (x, z) => (lakeFrozen(lakeIndex(z), ctx.state.env) ? 0 : lakeAt(x, z));
  const size = tier === 0 ? 128 : 256;
  const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  target.texture.name = 'wakes';
  const uMap = { value: new THREE.Vector4(0, 0, 1 / MAP, 0) };        // middle, one over its width, and whether there is one
  const uNow = { value: 0 };
  const scene = new THREE.Scene();
  const cam = new THREE.Camera();

  /* ------------------------------------------------------------ the trail */
  const strip = new THREE.InstancedBufferGeometry();
  {
    const p = [], at = [];
    for (const side of [-1, 0, 1]) {
      const o = p.length / 3;
      for (const end of [0, 1]) for (const u of [-1, 1]) p.push(side, end, u);
      at.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
    strip.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    strip.setIndex(at);
  }
  const trail = instanced(strip, ['aA', 'aB', 'aC', 'aD', 'aE'], SLOTS * 2);
  const trailMesh = new THREE.Mesh(strip, pass({
    name: 'wake-trail',
    uniforms: { uMap, uNow },
    vertexShader: /* glsl */`
      // place and heading at either end; when, and how strongly; how fast it opens, how late
      // the churn is; and for the whole piece its beam and how many metres had gone before
      attribute vec4 aA, aB, aC, aD, aE;
      uniform vec4 uMap; uniform float uNow;
      varying vec4 vQ; varying vec2 vR;
      void main() {
        float end = position.y, side = position.x, u = position.z;
        vec2 p = mix( aA.xy, aB.xy, end ), d = normalize( mix( aA.zw, aB.zw, end ) + 1e-5 );
        float age = uNow - mix( aC.x, aC.y, end ), str = mix( aC.z, aC.w, end );
        float open = mix( aD.x, aD.y, end ), late = mix( aD.z, aD.w, end ), beam = aE.x;
        vec2 n = vec2( - d.y, d.x );
        float w = side == 0.0 ? beam * 0.95 + 0.24 * age : beam * 0.40 + 0.18 + 0.14 * age * ( 0.6 + 0.4 * open );
        p += n * ( side * ( beam * 0.18 + open * age ) + ( side == 0.0 ? u : u * side ) * w );
        vQ = vec4( age, u, aE.y + end * distance( aA.xy, aB.xy ), str );
        vR = vec2( side, late );
        gl_Position = vec4( ( p - uMap.xy ) * uMap.z * 2.0, 0.0, 1.0 );
        if ( aC.z + aC.w <= 0.0 || age > 7.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vQ; varying vec2 vR;
      void main() {
        float age = vQ.x, u = vQ.y, s = vQ.z, str = vQ.w;
        float in_ = smoothstep( 1.0, 0.75, abs( u ) );
        if ( vR.x != 0.0 ) {
          // Not one line but a row of short crests, each a little behind the one before,
          // and a second, lower row inside the first.
          float row = 0.70 + 0.30 * sin( s * 3.9 + u * 2.6 ) * sin( s * 1.3 + 1.0 );
          float a = str * row * smoothstep( 0.0, 0.10, age ) * exp( - age * 0.50 );
          float c = ( u - 0.42 ) * 3.3, t = ( u - 0.02 ) * 3.6, c2 = ( u + 0.38 ) * 3.8;
          float top = exp( - c * c );
          gl_FragColor = vec4( top * a + exp( - c2 * c2 ) * a * 0.5 * smoothstep( 0.1, 0.7, age ), exp( - t * t ) * a * 0.55,
            top * str * 1.55 * row * exp( - age * 0.95 ), top * str * exp( - age * 1.2 ) ) * in_;
        } else {
          float late = max( age - vR.y, 0.0 );
          float a = str * smoothstep( vR.y * 0.85, vR.y * 1.15 + 0.05, age ) * in_;
          float mid = 1.0 - u * u;
          gl_FragColor = vec4( 0.0, 0.25 * exp( - late * 1.6 ) * mid, ( 0.70 * exp( - late * 2.0 ) + 0.62 * exp( - late * 0.55 ) ) * ( 0.25 + 0.75 * mid ), 2.2 * exp( - late * 0.36 ) * mid ) * a;
        }
      }`,
  }));
  trailMesh.frustumCulled = false;
  scene.add(trailMesh);

  /* ------------------------------------------------------------ the marks */
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 2, 1, 3]);
  const mark = instanced(quad, ['aA', 'aB'], MARKS);
  const markMesh = new THREE.Mesh(quad, pass({
    name: 'wake-marks',
    uniforms: { uMap, uNow },
    vertexShader: /* glsl */`
      attribute vec4 aA, aB;       // place, size, turn; when, how long, what, how strong
      uniform vec4 uMap; uniform float uNow;
      varying vec2 vP; varying vec4 vK;
      void main() {
        float u = ( uNow - aB.x ) / max( aB.y, 0.01 );
        float c = cos( aA.w ), s = sin( aA.w );
        vP = position.xy;
        vK = vec4( u, aB.z, aB.w, aA.w );
        vec2 q = position.xy * aA.z * ( aB.z < 0.5 ? 0.75 + 0.45 * u : 0.55 + 0.75 * u );
        vec2 p = aA.xy + vec2( q.x * c - q.y * s, q.x * s + q.y * c );
        gl_Position = vec4( ( p - uMap.xy ) * uMap.z * 2.0, 0.0, 1.0 );
        if ( u < 0.0 || u > 1.0 || aB.w <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vP; varying vec4 vK;
      void main() {
        float u = vK.x, r = length( vP ), a = atan( vP.y, vP.x );
        float rim = smoothstep( 1.0, 0.55, r ), left = ( 1.0 - u ) * ( 1.0 - u ) * vK.z;
        if ( vK.y < 0.5 ) {
          // A whirl: what an oar leaves when it comes out. A dent, and two arms of foam wound into it.
          float arm = smoothstep( 0.1, 0.9, sin( a * 2.0 + r * 5.5 - u * 7.0 + vK.w ) );
          gl_FragColor = vec4( 0.05 * arm * rim, 0.34 * exp( - r * r * 7.0 ) * smoothstep( 0.0, 0.12, u ), ( 0.35 + 0.65 * arm ) * rim, 0.9 * rim ) * left;
        } else if ( vK.y < 1.5 ) {
          // Something came down here. Torn at the edge, and no two alike.
          float e = r * ( 1.0 + 0.24 * sin( a * 3.0 + vK.w * 5.0 ) + 0.15 * sin( a * 7.0 - vK.w * 3.0 ) );
          float lump = exp( - pow( ( e - 0.35 - 0.30 * u ) * 4.5, 2.0 ) ) * ( 0.6 + 0.4 * sin( a * 2.0 + vK.w * 7.0 ) );
          gl_FragColor = vec4( lump * 0.24 * ( 1.0 - u ), 0.18 * exp( - e * e * 6.0 ), 1.15 * smoothstep( 1.0, 0.35, e ), 0.9 * smoothstep( 1.0, 0.3, e ) ) * left;
        } else {
          // A ripple leaving the side of something that lies still: a short bow, no more.
          float c = ( length( vP * vec2( 0.62, 1.0 ) + vec2( 0.0, 0.5 ) ) - 0.80 ) * 7.0;
          float k = exp( - c * c ) * smoothstep( 0.95, 0.35, abs( vP.x ) ) * smoothstep( 0.0, 0.2, u );
          float c2 = c + 2.2;
          gl_FragColor = vec4( k, exp( - c2 * c2 ) * smoothstep( 0.9, 0.3, abs( vP.x ) ) * 0.6, 0.0, 0.0 ) * left;
        }
      }`,
  }));
  markMesh.frustumCulled = false;
  scene.add(markMesh);

  /* ------------------------------------------------------------ the spray */
  const DROPS = tier === 0 ? 72 : tier === 1 ? 120 : 200;
  const card = new THREE.InstancedBufferGeometry();
  card.setAttribute('position', quad.attributes.position);
  card.setIndex(quad.index);
  const drop = instanced(card, ['aA', 'aB', 'aC'], DROPS);
  const spray = new THREE.Mesh(card, new THREE.ShaderMaterial({
    name: 'water-spray', fog: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...SKY, uNow, uLit: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec4 aA, aB, aC;       // from where, when; how thrown, how long; size, what, which, where the water is
      uniform float uNow;
      varying vec2 vP; varying vec4 vK;
      #include <fog_pars_vertex>
      void main() {
        float age = uNow - aA.w, u = age / max( aB.w, 0.01 );
        // Fine spray is stopped by the air almost at once and hangs; drops are not.
        float drag = aC.y > 0.5 ? ( 1.0 - exp( - age * 3.4 ) ) / 3.4 : age;
        float g = aC.y > 0.5 ? 1.1 : 9.0;
        vec3 w = aA.xyz + aB.xyz * drag - vec3( 0.0, 0.5 * g * age * age, 0.0 );
        vec3 v = aB.xyz - vec3( 0.0, g * age, 0.0 );
        vec4 mvPosition = viewMatrix * vec4( w, 1.0 );
        vec2 dir = ( viewMatrix * vec4( v, 0.0 ) ).xy;
        float sp = length( dir );
        dir = sp > 0.05 && aC.y < 0.5 ? dir / sp : vec2( cos( aC.z * 40.0 ), sin( aC.z * 40.0 ) );
        float s = aC.x * ( aC.y > 0.5 ? 0.45 + 1.6 * u : 1.0 );
        vec2 q = position.xy * vec2( s * ( aC.y > 0.5 ? 1.0 : 0.62 ), s * ( aC.y > 0.5 ? 1.0 : 1.0 + min( sp * 0.16, 1.2 ) ) );
        mvPosition.xy += vec2( dir.y * q.x + dir.x * q.y, - dir.x * q.x + dir.y * q.y );
        vP = position.xy;
        vK = vec4( u, aC.y, aC.z, smoothstep( aC.w - 0.10, aC.w + 0.03, w.y ) );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        if ( u < 0.0 || u > 1.0 || aB.w <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vP; varying vec4 vK;
      uniform float uLit;
      #include <fog_pars_fragment>
      float h1( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
      void main() {
        float a;
        if ( vK.y > 0.5 ) {
          float r = length( vP ), t = atan( vP.y, vP.x );
          r *= 1.0 + 0.20 * sin( t * 3.0 + vK.z * 50.0 ) + 0.12 * sin( t * 5.0 - vK.z * 80.0 );
          a = smoothstep( 1.0, 0.1, r ) * 0.30 * ( 1.0 - vK.x ) * smoothstep( 0.0, 0.1, vK.x );
        } else {
          // One card is a handful of drops: a few round ones of different sizes, not a ball.
          a = 0.0;
          for ( int i = 0; i < 5; i ++ ) {
            vec2 c = vec2( h1( vec2( vK.z * 91.0, float( i ) ) ), h1( vec2( float( i ) + 7.0, vK.z * 57.0 ) ) ) * 1.5 - 0.75;
            float r = 0.10 + 0.20 * h1( vec2( float( i ) * 3.0 + 1.0, vK.z * 33.0 ) );
            a = max( a, smoothstep( r, r * 0.45, length( vP - c ) ) );
          }
          a *= 0.92 * smoothstep( 1.0, 0.7, vK.x );
        }
        a *= vK.w;
        if ( a < 0.01 ) discard;
        gl_FragColor = vec4( vec3( 0.90, 0.95, 0.96 ) * mix( vec3( 1.0 ), skyTint, 0.5 ) * uLit, a );
        #include <fog_fragment>
      }`,
  }));
  spray.name = 'water-spray';
  spray.frustumCulled = false;
  spray.visible = false;
  spray.renderOrder = 3;

  /* ------------------------------------------------------------ who, where */
  let now = 0, lastTrail = -99, lastDrop = -99;
  let atMark = 0, atDrop = 0, capT = 0;
  let seed = 5;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
  const walker = (first) => ({ first, at: 0, x: 0, z: 0, hx: 0, hz: 0, px: 0, pz: 0, pt: 0, ps: 0, po: 0, pl: 0, gone: 0, on: false, lap: 0, beat: 0, side: 1, speed: 0, lx: 0, lz: 0 });
  const you = walker(0), him = walker(SLOTS);

  function put(w, x, z, hx, hz, str, beam, open, late) {
    const a = trail.a, i = (w.first + w.at) * trail.step;
    a[i] = w.px; a[i + 1] = w.pz; a[i + 2] = w.hx; a[i + 3] = w.hz;
    a[i + 4] = x; a[i + 5] = z; a[i + 6] = hx; a[i + 7] = hz;
    a[i + 8] = w.pt; a[i + 9] = now; a[i + 10] = w.ps; a[i + 11] = str;
    a[i + 12] = w.po; a[i + 13] = open; a[i + 14] = w.pl; a[i + 15] = late; a[i + 16] = beam; a[i + 17] = w.gone;
  }
  /** One step of somebody's track. `head` is where the water parts, `str` how hard. */
  function go(w, x, z, hx, hz, str, beam, open, late, every) {
    const far = Math.hypot(x - w.px, z - w.pz);
    if (!w.on || far > 3) {
      w.on = true; w.px = x; w.pz = z; w.hx = hx; w.hz = hz; w.pt = now; w.ps = 0; w.po = open; w.pl = late;
      w.at = (w.at + 1) % SLOTS;
      put(w, x, z, hx, hz, 0, beam, open, late);
      return;
    }
    put(w, x, z, hx, hz, str, beam, open, late);
    if (str > 0) lastTrail = now;
    if (far > every || now - w.pt > 0.3) {
      w.px = x; w.pz = z; w.hx = hx; w.hz = hz; w.pt = now; w.ps = str; w.po = open; w.pl = late; w.gone = (w.gone + far) % 1000;
      w.at = (w.at + 1) % SLOTS;
      put(w, x, z, hx, hz, str, beam, open, late);
    }
  }
  function stamp(x, z, r, kind, life, str, turn = rnd() * 6.28) {
    const a = mark.a, i = atMark * mark.step;
    atMark = (atMark + 1) % MARKS;
    a[i] = x; a[i + 1] = z; a[i + 2] = r; a[i + 3] = turn;
    a[i + 4] = now; a[i + 5] = life; a[i + 6] = kind; a[i + 7] = str;
    mark.buf.needsUpdate = true;
    lastTrail = Math.max(lastTrail, now + life - 6);
  }
  /**
   * Throws water. (hx, hz) is the way it mostly goes, `up` how fast upward, `n` how
   * many cards, `size` metres; `mist` is how many of them only hang there.
   */
  function splash(x, z, hx, hz, up, n, size, spread = 0.9, mist = 0) {
    const y = waterHeight(x, z);
    const few = tier === 0 ? 0.5 : 1;
    for (let k = 0; k < Math.max(1, Math.round(n * few)); k++) {
      const a = drop.a, i = atDrop * drop.step;
      atDrop = (atDrop + 1) % DROPS;
      const t = rnd() * 6.28, s = spread * (0.3 + rnd());
      const fine = k < mist;
      a[i] = x + Math.cos(t) * size * 1.2; a[i + 1] = y; a[i + 2] = z + Math.sin(t) * size * 1.2; a[i + 3] = now - rnd() * 0.03;
      a[i + 4] = hx * (0.4 + rnd() * 0.9) + Math.cos(t) * s; a[i + 5] = up * (0.45 + rnd() * 0.75); a[i + 6] = hz * (0.4 + rnd() * 0.9) + Math.sin(t) * s;
      a[i + 7] = fine ? 0.9 + rnd() * 0.6 : Math.min(1.6, 0.30 + up * 0.22);
      a[i + 8] = size * (fine ? 2.2 : 0.55 + rnd() * 0.75); a[i + 9] = fine ? 1 : 0; a[i + 10] = rnd(); a[i + 11] = y;
    }
    drop.buf.needsUpdate = true;
    lastDrop = now;
  }
  /** Water against something that lies still: now and then, somewhere along its side, a little. */
  function lap(w, dt, x, z, yaw, half, len, str) {
    w.lap -= dt;
    if (w.lap > 0) return;
    w.lap = 0.34 + rnd() * 0.5;
    const side = rnd() < 0.5 ? -1 : 1, along = (rnd() - 0.5) * 2 * len, c = Math.cos(yaw), s = Math.sin(yaw);
    const lx = side * (half + 0.10), lz = along;
    // the bow of the ripple points away from her side
    const ox = side * c, oz = -side * s;
    stamp(x + lx * c + lz * s, z - lx * s + lz * c, 0.30 + rnd() * 0.30, 2, 1.1 + rnd() * 0.8, str * (0.6 + rnd() * 0.6), Math.atan2(-ox, oz) + (rnd() - 0.5) * 0.8);
  }

  /**
   * @param {number} dt
   * @param {object} s     the game's state
   * @param {number} light how bright white is just now
   */
  function update(dt, s, light) {
    now += dt;
    spray.material.uniforms.uLit.value = light;
    const p = s.player, m = s.monster;
    const live = s.phase === 'playing' || s.phase === 'menu' || s.phase === 'dead' || s.phase === 'won';
    const wet = live && p && p.pos.y < 0.6 ? waterAt(p.pos.x, p.pos.z) : 0;
    const boat = ctx.boats && p && p.boat ? ctx.boats.seat : null;
    if (wet > 0.03 || boat) {
      const x = p.pos.x, z = p.pos.z;
      const v = dt > 0 ? Math.hypot(x - you.lx, z - you.lz) / dt : 0;
      you.speed += ((v > 20 ? 0 : v) - you.speed) * Math.min(1, dt * 9);
      const yaw = boat ? boat.rotation.y : p.yaw;
      const hx = -Math.sin(yaw), hz = -Math.cos(yaw);
      if (boat) {
        const k = Math.min(1, you.speed / 5);
        go(you, x + hx * 1.95, z + hz * 1.95, hx, hz, 0.78 * k, 0.52, 0.31 * you.speed, 3.7 / Math.max(you.speed, 0.6), 0.5);
        if (k < 0.5) lap(you, dt, x, z, yaw, 0.42, 1.5, 0.10);
        oar(x, z, hx, hz);
        // The bow cuts, and throws a little of it aside.
        you.beat -= dt * you.speed;
        if (k > 0.6 && you.beat <= 0) {
          you.beat = 0.8 + rnd() * 0.9;
          const d = rnd() < 0.5 ? -1 : 1;
          splash(x + hx * 1.7 - hz * d * 0.22, z + hz * 1.7 + hx * d * 0.22, hx * you.speed * 0.55 - hz * d * 1.5, hz * you.speed * 0.55 + hx * d * 1.5, 1.7, 3, 0.15, 0.4, 1);
        }
      } else {
        const k = Math.min(1, you.speed / 1.7) * Math.min(1, wet * 1.8);
        go(you, x + hx * 0.30, z + hz * 0.30, hx, hz, 0.34 * k, 0.26, 0.38 * you.speed, 0.55 / Math.max(you.speed, 0.5), 0.26);
        if (k < 0.35) lap(you, dt, x, z, yaw, 0.20, 0.12, 0.085 * wet);
        you.beat -= dt * you.speed;
        if (k > 0.3 && you.beat <= 0) {
          // Five fingers, and each of them is a stroke.
          you.beat = 0.42 + rnd() * 0.16;
          you.side = -you.side;
          const fx = x + hx * 0.34 - hz * you.side * 0.16, fz = z + hz * 0.34 + hx * you.side * 0.16;
          splash(fx, fz, hx * 1.1 - hz * you.side * 0.5, hz * 1.1 + hx * you.side * 0.5, 2.1 + 1.0 * wet, 7, 0.13, 0.7, 2);
          stamp(fx, fz, 0.34, 1, 1.5, 0.75 * k);
        }
      }
      you.lx = x; you.lz = z;
    } else { you.on = false; you.speed = 0; if (p) { you.lx = p.pos.x; you.lz = p.pos.z; } }

    const his = live && m && m.pos.y < 0.6 ? waterAt(m.pos.x, m.pos.z) : 0;
    if (his > 0.05 && p && Math.hypot(m.pos.x - p.pos.x, m.pos.z - p.pos.z) < 60) {
      const x = m.pos.x, z = m.pos.z, big = Math.max(1, m.scale || 1);
      const v = dt > 0 ? Math.hypot(x - him.lx, z - him.lz) / dt : 0;
      him.speed += ((v > 20 ? 0 : v) - him.speed) * Math.min(1, dt * 7);
      const hx = -Math.sin(m.yaw), hz = -Math.cos(m.yaw);
      const k = Math.min(1, him.speed / 2.6) * Math.min(1, his * 1.5);
      go(him, x + hx * 0.55 * big, z + hz * 0.55 * big, hx, hz, 0.72 * k, 0.62 * big, 0.36 * him.speed, 1.1 * big / Math.max(him.speed, 0.6), 0.45);
      if (k < 0.35) lap(him, dt, x, z, m.yaw, 0.5 * big, 0.4 * big, 0.14 * his);
      // His arms go round on a clock of their own; the water follows them.
      const now2 = Math.floor((m.stroke || 0) * 2);
      if (k > 0.25 && now2 !== him.beat) {
        him.beat = now2;
        const d = now2 ? 1 : -1;
        const fx = x + hx * 1.15 * big - hz * d * 0.62 * big, fz = z + hz * 1.15 * big + hx * d * 0.62 * big;
        splash(fx, fz, hx * 1.9, hz * 1.9, 4.0 + big * 0.5, 22, 0.30 * big, 1.8, 7);
        stamp(fx, fz, 0.95 * big, 1, 2.6, 1.0);
      }
      him.lx = x; him.lz = z;
    } else { him.on = false; him.speed = 0; if (m) { him.lx = m.pos.x; him.lz = m.pos.z; } }

    // The tops of the tallest waves, where a gust has hold of them: torn off, and blown along.
    if (tier > 0 && live && p && (capT -= dt) <= 0) {
      capT = 0.05;
      const x = p.pos.x + (rnd() - 0.5) * 22, z = p.pos.z - 2 - rnd() * 16;
      if (waterAt(x, z) > 0.9 && gustAt(x, z) > 0.25 && waterHeight(x, z) > 0.40) { splash(x, z, 1.7, 0.65, 1.3, 4, 0.11, 0.4, 2); capT = 0.35; }
    }

    uNow.value = now;
    spray.visible = now - lastDrop < 2.2;
    const on = now - lastTrail < 6.5;
    if (on) draw(p.pos.x, p.pos.z - 4.5);
    uMap.value.w = on ? 1 : 0;
    // Nobody has touched it for a while: start counting again, while the numbers are small.
    if (!on && !spray.visible && now > 60) { now = 0; lastTrail = lastDrop = -99; trail.a.fill(0); mark.a.fill(0); drop.a.fill(0); drop.buf.needsUpdate = mark.buf.needsUpdate = true; you.on = him.on = false; }
  }

  /** The oar goes in, pulls, and comes out. */
  let inWater = false;
  function oar(x, z, hx, hz) {
    const o = ctx.boats.oar;
    if (!o) return;
    const wasIn = inWater;
    inWater = o.wet;
    if (inWater === wasIn) return;
    const ox = x - hz * o.side * 0.86 + hx * (inWater ? 0.75 : -0.55), oz = z + hx * o.side * 0.86 + hz * (inWater ? 0.75 : -0.55);
    if (inWater) {
      splash(ox, oz, hx * 1.2 - hz * o.side * 0.7, hz * 1.2 + hx * o.side * 0.7, 2.1, 7, 0.13, 0.7, 2);
      stamp(ox, oz, 0.42, 1, 1.4, 0.8);
    } else {
      splash(ox, oz, -hx * 1.5, -hz * 1.5, 2.3, 9, 0.13, 0.6, 2);
      stamp(ox, oz, 0.48, 0, 2.6, 1.0);
      stamp(ox - hx * 0.5 - hz * o.side * 0.22, oz - hz * 0.5 + hx * o.side * 0.22, 0.34, 0, 2.2, 0.8);
    }
  }

  const _clear = new THREE.Color();
  function draw(x, z) {
    const r = ctx.engine && ctx.engine.renderer;
    if (!r) return;
    const t = MAP / size;
    uMap.value.x = Math.round(x / t) * t;
    uMap.value.y = Math.round(z / t) * t;
    trail.buf.needsUpdate = true;
    const keep = r.getRenderTarget(), alpha = r.getClearAlpha(), auto = r.autoClear;
    r.getClearColor(_clear);
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    r.setRenderTarget(target);
    r.render(scene, cam);
    r.setRenderTarget(keep);
    r.setClearColor(_clear, alpha);
    r.autoClear = auto;
  }
  // Once now, behind the loading card, so that the first stroke of a run builds nothing.
  draw(0, 0);

  return {
    spray, uMap, target, update, splash, stamp,
    reset() { lastTrail = lastDrop = -99; trail.a.fill(0); mark.a.fill(0); drop.a.fill(0); drop.buf.needsUpdate = mark.buf.needsUpdate = true; you.on = him.on = false; uMap.value.w = 0; spray.visible = false; },
    get on() { return uMap.value.w > 0; },
  };
}
