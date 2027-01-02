import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { FOREST, BEACH, MOUNTAIN } from './biome.js';
import { wetOrIce } from './coast.js';
import { layMix } from './way.js';
import { driftAt } from './ground.js';
import { coverAt } from '../core/seasons.js';

/**
 * world/tracks.js - the marks the hand and the Protector leave in soft ground.
 *
 * Sand and snow take a clean print, mud a good one, leaf mould a faint one and a
 * street none at all. Each print is one flat square whose shape is worked out in
 * the shader: how deep it is at a point, and how deep a little way toward the
 * sun, which tells the wall that is in shadow from the wall that is lit. It is
 * multiplied into the ground under it, so it is always the colour of that ground.
 *
 * Prints fill in again after some seconds, and in snow they stay: run a circle and
 * you cross your own way, and his. There is room for a fixed number, and the oldest
 * makes way.
 */
const ROOM = 384;
/** How long they stay in deep snow, in seconds. */
const STAY = 75;
const GY = CONFIG.world.groundY;
/** Where the sun stands, seen from above. It never moves: see GROUNDS in ground.js. */
const SUN = new THREE.Vector2(-0.56, 0.47).normalize();

export function createTracks(sampleGroundY, env) {
  const g = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  g.index = plane.index;
  g.setAttribute('position', plane.attributes.position);
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(ROOM * 12), 12);
  buf.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iA', new THREE.InterleavedBufferAttribute(buf, 4, 0));   // x, z, turn, half size
  g.setAttribute('iB', new THREE.InterleavedBufferAttribute(buf, 4, 4));   // when, whose (and a quarter of how snowy), how deep, how long it lasts
  g.setAttribute('iH', new THREE.InterleavedBufferAttribute(buf, 4, 8));   // the ground under its four corners
  g.instanceCount = ROOM;
  const uniforms = { uNow: { value: 0 }, uSunny: { value: 1 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 iA, iB, iH;
      uniform float uNow;
      varying vec2 vQ;
      varying vec3 vK;       // whose, how deep now
      varying vec2 vSun;
      void main() {
        float c = cos( iA.z ), s = sin( iA.z );
        vec2 q = position.xz;
        vec3 w = vec3( iA.x + ( q.x * c - q.y * s ) * iA.w, 0.0, iA.y + ( q.x * s + q.y * c ) * iA.w );
        // The corners are numbered as position runs: left far, right far, left near, right near.
        w.y = q.y < 0.0 ? ( q.x < 0.0 ? iH.x : iH.y ) : ( q.x < 0.0 ? iH.z : iH.w );
        float age = ( uNow - iB.x ) / max( iB.w, 0.1 );
        float deep = iB.z * ( 1.0 - smoothstep( 0.45, 1.0, age ) ) * ( 1.0 - smoothstep( 22.0, 34.0, distance( w, cameraPosition ) ) );
        vQ = q;
        vK = vec3( iB.y, deep, iA.w );
        vec2 l = vec2( ${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)} );
        vSun = vec2( l.x * c + l.y * s, l.y * c - l.x * s );
        gl_Position = projectionMatrix * viewMatrix * vec4( w, deep > 0.004 && age >= 0.0 ? 1.0 : 0.0 );
      }`,
    fragmentShader: /* glsl */`
      uniform float uSunny;
      varying vec2 vQ;
      varying vec3 vK;
      varying vec2 vSun;
      float bar( vec2 p, vec2 a, vec2 b, float r ) { vec2 d = b - a, e = p - a; return length( e - d * clamp( dot( e, d ) / dot( d, d ), 0.0, 1.0 ) ) - r; }
      float join( float a, float b, float k ) { float h = max( k - abs( a - b ), 0.0 ) / k; return min( a, b ) - h * h * k * 0.25; }
      // Less than nothing inside the print. Forward is -y.
      float print( vec2 p ) {
        float d;
        if ( vK.x < 0.5 ) {
          // The hand: heel, palm, four fingertips that dug in, and a thumb.
          d = length( ( p - vec2( 0.02, 0.30 ) ) * vec2( 1.0, 0.92 ) ) - 0.34;
          d = join( d, bar( p, vec2( - 0.30, 0.20 ), vec2( - 0.62, - 0.08 ), 0.105 ), 0.10 );
          d = join( d, bar( p, vec2( - 0.20, 0.00 ), vec2( - 0.32, - 0.62 ), 0.085 ), 0.08 );
          d = join( d, bar( p, vec2( - 0.04, - 0.05 ), vec2( - 0.07, - 0.76 ), 0.090 ), 0.08 );
          d = join( d, bar( p, vec2( 0.12, - 0.02 ), vec2( 0.18, - 0.68 ), 0.085 ), 0.08 );
          d = join( d, bar( p, vec2( 0.26, 0.08 ), vec2( 0.40, - 0.46 ), 0.075 ), 0.08 );
        } else {
          // The Protector: a heavy bare foot. whose is 1 for the left one and 2 for the right.
          p.x *= vK.x < 1.5 ? 1.0 : - 1.0;
          d = length( ( p - vec2( 0.02, 0.52 ) ) ) - 0.30;
          d = join( d, length( ( p - vec2( 0.00, - 0.22 ) ) * vec2( 1.0, 0.86 ) ) - 0.37, 0.34 );
          d = min( d, length( p - vec2( 0.30, - 0.74 ) ) - 0.150 );
          d = min( d, length( p - vec2( 0.06, - 0.80 ) ) - 0.105 );
          d = min( d, length( p - vec2( - 0.13, - 0.75 ) ) - 0.092 );
          d = min( d, length( p - vec2( - 0.29, - 0.66 ) ) - 0.082 );
          d = min( d, length( p - vec2( - 0.42, - 0.53 ) ) - 0.072 );
        }
        return d;
      }
      float depth( vec2 p ) { return smoothstep( 0.05, - 0.07, print( p ) ); }
      void main() {
        float here = depth( vQ );
        float step_ = clamp( 0.022 / vK.z, 0.06, 0.13 );
        float d = here - depth( vQ + vSun * step_ );
        // A little of what was pushed out stands up round the edge.
        float rim = smoothstep( 0.20, 0.03, print( vQ ) ) * ( 1.0 - here );
        float k = 1.0 - 0.22 * here + 0.10 * rim - max( d, 0.0 ) * 0.62 * uSunny + max( - d, 0.0 ) * 0.42 * uSunny;
        // Snow is trodden down a hand deep. What is left of the light in there has come
        // through the snow, and it is blue; and nothing stands out brighter than the snow.
        float snow = fract( vK.x ) * 4.0;
        vec3 s = mix( vec3( 1.0 ), vec3( 0.66, 0.78, 0.95 ), here * ( 0.75 + 0.25 * uSunny ) ) * ( 1.0 - max( d, 0.0 ) * 0.34 * uSunny + max( - d, 0.0 ) * 0.22 * uSunny );
        s *= 1.0 + 0.012 * rim;
        gl_FragColor = vec4( 0.5 * mix( vec3( 1.0 ), mix( vec3( k ), s, snow ), vK.y ), 1.0 );
      }`,
    transparent: true, depthWrite: false,
    // Twice what is there times this: a half changes nothing.
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }));
  mesh.name = 'contact tracks';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 0.7;
  mesh.userData.noMirror = true;
  mesh.visible = false;

  const a = buf.array;
  const mix = { a: 0, b: 0, w: 0 };
  let next = 0; let until = -1e9;      // when the last of them has filled in
  const hand = { x: 1e9, z: 0, side: 1 };
  const foot = { x: 1e9, z: 0, side: 1 };

  /** How well the ground takes a print, 0 to 1. */
  function soft(x, z, snow) {
    if (wetOrIce(x, z, env) > 0) return 0;
    layMix(x, z, env, mix);
    const b = mix.w > 0.5 ? mix.b : mix.a;
    let k = 0;
    if (b === BEACH) k = driftAt(b, x, z) > 0.4 ? 0.3 : 1;
    else if (b === FOREST) { const d = driftAt(b, x, z); k = d < -0.3 ? 0.85 : d > 0.3 ? 0.45 : 0.30; } else if (b === MOUNTAIN) k = driftAt(b, x, z) < -0.3 ? 0.45 : 0.28;
    return Math.max(k, snow * 0.95);
  }

  function put(now, x, z, yaw, size, whose, deep, life) {
    if (deep < 0.05) return;
    const o = next * 12;
    next = (next + 1) % ROOM;
    const c = Math.cos(yaw) * size; const s = Math.sin(yaw) * size;
    a[o] = x; a[o + 1] = z; a[o + 2] = yaw; a[o + 3] = size;
    a[o + 4] = now; a[o + 5] = whose; a[o + 6] = deep; a[o + 7] = life;
    a[o + 8] = sampleGroundY(x - c + s, z - s - c) + 0.02;
    a[o + 9] = sampleGroundY(x + c + s, z + s - c) + 0.02;
    a[o + 10] = sampleGroundY(x - c - s, z - s + c) + 0.02;
    a[o + 11] = sampleGroundY(x + c - s, z + s + c) + 0.02;
    buf.addUpdateRange(o, 12);
    buf.needsUpdate = true;
    until = Math.max(until, now + life);
  }

  /** One pair of steps: somebody has come `stride` further since the last. */
  function walk(w, p, now, stride, wide, size, whose, life, snow) {
    const dx = p.x - w.x; const dz = p.z - w.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < stride * stride) return;
    if (d2 < 36) {
      const d = Math.sqrt(d2);
      const nx = dx / d; const nz = dz / d;
      w.side = -w.side;
      const x = w.x - nz * wide * w.side; const z = w.z + nx * wide * w.side;
      // Forward is -z when the turn is nothing.
      const on = Math.min(0.9, snow);
      put(now, x, z, Math.atan2(nx, -nz) + w.side * 0.10, size, (whose ? (w.side > 0 ? 1 : 2) : 0) + on * 0.25, soft(x, z, snow), life + (STAY - life) * on);
    }
    w.x = p.x; w.z = p.z;
  }

  let clock = 0;
  function update(dt, s, L) {
    clock += dt;
    // Kept small, so that a phone's floats can still tell a tenth of a second.
    uniforms.uNow.value = clock;
    buf.clearUpdateRanges();
    uniforms.uSunny.value = L ? 0.35 + 0.65 * Math.min(1, L.sunI / 2.4) : 1;
    const p = s.player; const m = s.monster;
    if (p && p.pos && !p.car && !p.boat && p.pos.y < GY + 0.9 && p.pos.y - sampleGroundY(p.pos.x, p.pos.z) < 0.12) walk(hand, p.pos, clock, 0.78, 0.07, 0.235, 0, 9, coverAt(s.env, p.pos.x, p.pos.z));
    else hand.x = 1e9;
    if (m && m.pos) walk(foot, m.pos, clock, 1.5, 0.42, 0.60, 1, 14, coverAt(s.env, m.pos.x, m.pos.z));
    mesh.visible = clock < until;
  }
  function reset() {
    for (let i = 0; i < ROOM; i++) a[i * 12 + 6] = 0;
    buf.clearUpdateRanges(); buf.needsUpdate = true;
    hand.x = foot.x = 1e9; until = -1e9; clock = 0; next = 0; mesh.visible = false;
  }
  reset();
  return { mesh, update, reset };
}
