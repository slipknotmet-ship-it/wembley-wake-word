import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { biomeAt, BIOME_NAMES, carKeep } from '../world/biome.js';
import { wayOn, placeAt } from '../world/way.js';
import {
  mulberry32, hash2, vnoise, paint, fuse, loft, put,
  createSurface, createBatch, createBillboards, syncEnv, track,
  warmUp, loadModel, loadTexture, GLOW, PUFF, PUFF2, SPARK,
} from './propkit.js';

/**
 * EMEEM - the ground turns on you.
 *
 *   THORNS     forest, mountain   half speed, and a point a second
 *   MUD        forest, city       60% speed
 *   QUICKSAND  beach              slower the longer you stay; a jump frees you
 *   ROCKS      mountain           a shadow, 1.2 seconds, then a boulder. It throws
 *                                 you, and it breaks a shield; and with him right
 *                                 behind you it goes on to him and puts him on his back
 *   VENTS      city               steam on a beat; stand on one and it throws you
 *
 * THREE RULES HOLD FOR ALL OF THEM.
 *
 * None of them kills. They cost pace, points or footing, and the Protector does
 * the rest.
 *
 * None of them is a wall. Not one has a collider, and a patch is only laid
 * where there is a lane of open ground down at least one side of it, so the
 * worst any of them can do is make you choose.
 *
 * The Protector pays too. Mud and thorns drag at it, a rock that lands on it
 * knocks it over, steam in its face slows it. So every one of them is also something
 * you can lead it through.
 *
 * WHERE THEY ARE is a pure function of the ground: the plane is cut into cells
 * and each cell rolls its own dice, seeded by its coordinates, exactly as the
 * world does its chunks. Turn round and the mud is where you left it. Rocks are
 * the exception - they fall where you are, on a clock.
 *
 * This module writes four numbers a frame to `state.hazards` (playerMul,
 * monsterMul, sink, inside) and player.js and monster.js read them. Slows
 * combine as a MINIMUM everywhere: standing in mud at the edge of a lake is as
 * slow as the worse of the two, never the product.
 */

const TAU = Math.PI * 2;
const H = CONFIG.hazards;
const GY = CONFIG.world.groundY;

export const HAZARD_KINDS = ['thorns', 'mud', 'quicksand', 'rocks', 'vents'];
/** Kinds that sit in a cell, as opposed to falling on you. */
const PLACED = ['thorns', 'mud', 'quicksand', 'vents'];

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

/* =================================================================== models */

/**
 * A bramble: canes that leave the ground, arch over and root again, crossing
 * each other, set with hooked thorns, and a scatter of leaves turned red. Built
 * at radius 1 and height ~0.42 so an instance scales it to its patch.
 */
function buildBramble(seed) {
  const rnd = mulberry32(seed);
  const parts = [];
  const canes = 24;
  const p = new THREE.Vector3(), t = new THREE.Vector3(), q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  const n1 = new THREE.Vector3(), n2 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let c = 0; c < canes; c++) {
    // Rooted anywhere in the patch, thicker toward the middle.
    const a = rnd() * TAU, r = Math.sqrt(rnd()) * 0.86;
    const x0 = Math.cos(a) * r, z0 = Math.sin(a) * r;
    const dir = rnd() * TAU, len = 0.55 + rnd() * 0.75;
    let x1 = x0 + Math.cos(dir) * len, z1 = z0 + Math.sin(dir) * len;
    const e = Math.hypot(x1, z1);
    if (e > 1.02) { x1 *= 1.02 / e; z1 *= 1.02 / e; }
    const tall = 0.20 + rnd() * 0.30 * (1.15 - r);
    const wob = rnd() * TAU, wa = 0.05 + rnd() * 0.07;
    const thick = 0.012 + rnd() * 0.010;
    const segs = 6, rings = [];
    const at = (u, out) => {
      // Not a parabola: up steeply, over, then drooping onto its tip.
      const s = Math.sin(Math.PI * Math.min(1, u * 0.97 + 0.02));
      out.set(
        lerp(x0, x1, u) + Math.sin(u * 5 + wob) * wa,
        s ** 0.75 * tall - 0.02,
        lerp(z0, z1, u) + Math.cos(u * 4 + wob) * wa,
      );
      return out;
    };
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      at(u, p);
      at(Math.min(1, u + 0.02), t).sub(at(Math.max(0, u - 0.02), n1)).normalize();
      n1.crossVectors(t, up).normalize();
      n2.crossVectors(n1, t);
      const w = thick * (1 - 0.72 * u);
      const ring = [];
      for (let k = 0; k < 4; k++) {
        const ka = (k / 4) * TAU, cs = Math.cos(ka) * w, sn = Math.sin(ka) * w;
        ring.push([p.x + n1.x * cs + n2.x * sn, p.y + n1.y * cs + n2.y * sn, p.z + n1.z * cs + n2.z * sn]);
      }
      rings.push(ring);
    }
    const dead = rnd() < 0.4;
    parts.push(paint(loft(rings, false, false), dead ? 0x5e4431 : 0x4c2620, 0.62, 0, (x, y, z, nx, ny, nz, o) => {
      const g = 0.45 + 0.65 * smooth(0, 0.3, y) + 0.25 * ny;
      o.r *= g; o.g *= g; o.b *= g;
    }));
    // Thorns, hooked back down the cane, pale at the point.
    const spikes = 6;
    for (let i = 1; i <= spikes; i++) {
      const u = (i + rnd() * 0.6) / (spikes + 1.2);
      at(u, p);
      const ta = rnd() * TAU;
      const h = 0.055 + rnd() * 0.035;
      const g = new THREE.ConeGeometry(0.0115, h, 3, 1, true);
      g.translate(0, h / 2, 0);
      paint(g, 0x4a1c1c, 0.45, 0, (x, y, z, nx, ny, nz, o) => {
        const k = smooth(0.2, 1, y / h);
        o.r = lerp(o.r, 0.78, k); o.g = lerp(o.g, 0.58, k); o.b = lerp(o.b, 0.36, k);
      });
      q.setFromUnitVectors(up, n1.set(Math.cos(ta), 0.35 + rnd() * 0.9, Math.sin(ta)).normalize());
      g.applyQuaternion(q);
      g.translate(p.x, p.y, p.z);
      parts.push(g);
    }
    // Leaves in threes near the top of the arch, folded along the rib.
    const leaves = rnd() < 0.75 ? 3 : 1;
    for (let i = 0; i < leaves; i++) {
      at(0.25 + rnd() * 0.5, p);
      const L = 0.060 + rnd() * 0.045, w = L * 0.27, lift = w * 0.7;
      const g = new THREE.BufferGeometry();
      // Stem, two edges either side of a sunken rib, drooping tip.
      const half = [0, 0, 0, L * 0.30, lift, w, L * 0.62, lift * 0.8, w * 0.8, L, -L * 0.22, 0,
        L * 0.62, lift * 0.8, -w * 0.8, L * 0.30, lift, -w, L * 0.36, 0, 0, L * 0.66, -L * 0.04, 0];
      g.setAttribute('position', new THREE.Float32BufferAttribute([...half, ...half], 3));
      const up6 = [0, 1, 6, 1, 2, 7, 1, 7, 6, 2, 3, 7, 0, 6, 5, 6, 7, 4, 6, 4, 5, 7, 3, 4];
      const both = up6.slice();
      for (let k = 0; k < up6.length; k += 3) both.push(up6[k] + 8, up6[k + 2] + 8, up6[k + 1] + 8);
      g.setIndex(both);
      g.computeVertexNormals();
      const hue = rnd();
      paint(g, hue < 0.55 ? 0x35401a : (hue < 0.85 ? 0x55251a : 0x5c4720), 0.6, 0);
      q.setFromAxisAngle(X, (rnd() - 0.5) * 1.4);
      g.applyQuaternion(q);
      q.setFromAxisAngle(up, rnd() * TAU);
      g.applyQuaternion(q);
      g.translate(p.x, p.y + 0.01, p.z);
      parts.push(g);
    }
  }
  return fuse(parts);
}

/** A cast-iron street grating in a collar of worn stone, at radius 1. */
function buildVent() {
  const parts = [];
  const soot = (x, y, z, nx, ny, nz, o) => {
    const n = 0.55 + 0.6 * vnoise(x * 9, y * 9, z * 9);
    o.r *= n; o.g *= n; o.b *= n;
  };
  const ringAt = (r, y) => { const out = []; for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU; out.push([Math.sin(a) * r, y, Math.cos(a) * r]); } return out; };
  parts.push(paint(loft([ringAt(1.02, 0), ringAt(1.0, 0.045), ringAt(0.965, 0.06), ringAt(0.80, 0.062), ringAt(0.785, 0.05)], false, false), 0x6c675e, 0.92, 0, soot));
  parts.push(paint(loft([ringAt(0.785, 0.04), ringAt(0.775, 0.082), ringAt(0.755, 0.09), ringAt(0.70, 0.09), ringAt(0.685, 0.08), ringAt(0.68, 0.01)], false, false), 0x4a4440, 0.45, 0.9, soot));
  // The dark it breathes out of.
  parts.push(paint(put(new THREE.CircleGeometry(0.70, 28), 0, 0.012, 0, -Math.PI / 2, 0, 0), 0x050404, 1, 0));
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.150, half = Math.sqrt(Math.max(0, 0.69 * 0.69 - x * x));
    parts.push(paint(put(new THREE.BoxGeometry(0.066, 0.055, half * 2), x, 0.055, 0), 0x55504a, 0.42, 0.9, soot));
  }
  parts.push(paint(put(new THREE.BoxGeometry(1.36, 0.045, 0.085), 0, 0.052, 0), 0x55504a, 0.42, 0.9, soot));
  return fuse(parts);
}

/** Drawn only if rock.glb is missing. */
function fallbackRock() {
  const g = new THREE.IcosahedronGeometry(0.62, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.72 + 0.5 * vnoise(p.getX(i) * 2.3 + 9, p.getY(i) * 2.3, p.getZ(i) * 2.3);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return fuse([paint(g, 0x8a7a68, 0.95, 0)]);
}

/* ------------------------------------------------- mud and quicksand: ground */

/**
 * A patch of different ground: one instanced quad lying on the floor, its
 * outline, its wetness and its relief all worked out per fragment from world
 * position, so no two are the same shape and nothing has an edge you could cut
 * yourself on.
 *
 * `kind` 0 is mud: churned earth round a standing puddle. Kind 1 is quicksand:
 * wet sand sliding inward for ever, in a funnel that is only in the lighting.
 */
function createPatch(kind) {
  const u = {
    uMap: { value: null }, uNor: { value: null }, uHas: { value: 0 }, uT: { value: 0 },
  };
  const blank = new THREE.DataTexture(new Uint8Array(kind ? [168, 132, 86, 255] : [92, 72, 54, 255]), 1, 1);
  blank.colorSpace = THREE.SRGBColorSpace;
  blank.needsUpdate = true;
  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  flat.needsUpdate = true;
  u.uMap.value = blank; u.uNor.value = flat;
  const mat = new THREE.MeshStandardMaterial({
    roughness: 1, metalness: 0, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  mat.defines = { ...(mat.defines || {}), PATCH_KIND: kind };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vQ;\nvarying vec2 vW;\nvarying vec2 vC;\nvarying float vFade;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  // The instance carries its own scale; Y scale is spare on a flat thing, so it
  // carries how far the patch has faded in.
  vQ = position.xz;
  vC = instanceMatrix[3].xz;
  vW = ( instanceMatrix * vec4( position, 1.0 ) ).xz;
  vFade = instanceMatrix[1].y;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vQ;
varying vec2 vW;
varying vec2 vC;
varying float vFade;
uniform sampler2D uMap;
uniform sampler2D uNor;
uniform float uT;
vec3 pNor;
float pRough;
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y );
}`)
      .replace('#include <map_fragment>', `
{
  float r = length( vQ );
  vec2 seed = fract( vC * 0.137 ) * 40.0;
  // Noise is asked about the patch, never about the world: ten kilometres out,
  // world coordinates have no decimals left for a hash to work with.
  vec2 vL = vW - vC + seed;
#if PATCH_KIND == 0
  // MUD. A ragged outline, a rim of churned earth, water standing in the middle.
  float n = vn( vQ * 2.6 + seed ) * 0.6 + vn( vQ * 6.5 + seed ) * 0.28 + vn( vQ * 15.0 + seed ) * 0.12;
  float edge = r + ( n - 0.5 ) * 0.62;
  float cover = 1.0 - smoothstep( 0.72, 0.93, edge );
  float wet = 1.0 - smoothstep( 0.40, 0.56, edge + ( vn( vQ * 9.0 - seed ) - 0.5 ) * 0.22 );
  vec3 soil = texture2D( uMap, vW * 0.42 ).rgb;
  vec3 nt = texture2D( uNor, vW * 0.42 ).xyz * 2.0 - 1.0;
  float lum = dot( soil, vec3( 0.33 ) );
  vec3 mudc = mix( vec3( 0.050, 0.032, 0.020 ), vec3( 0.20, 0.135, 0.085 ), smoothstep( 0.08, 0.34, lum ) );
  // Damp darkens toward the water.
  mudc *= mix( 1.0, 0.55, smoothstep( 0.85, 0.5, edge ) );
  diffuseColor.rgb = mix( mudc, vec3( 0.030, 0.021, 0.014 ), wet );
  // Water lies dead flat but for a slow shiver.
  vec2 rw = mat2( 0.8, 0.6, -0.6, 0.8 ) * vW;
  vec2 rip = vec2( sin( rw.x * 7.0 + uT * 1.3 + 2.0 * vn( vL * 1.3 ) ), sin( rw.y * 6.0 - uT * 1.1 + 2.0 * vn( vL * 1.1 + 7.0 ) ) );
  pNor = normalize( vec3( mix( nt.xy * 1.6, rip * 0.016, wet ), 1.0 ) );
  pRough = mix( mix( 0.42, 0.72, smoothstep( 0.5, 0.8, edge ) ), 0.045, wet );
  diffuseColor.a = cover * vFade;
#else
  // QUICKSAND. Two copies of the sand slide toward the middle half a cycle
  // apart, each fading out as it stretches: it never stops and never seams.
  float n = vn( vQ * 2.2 + seed ) * 0.7 + vn( vQ * 6.0 + seed ) * 0.3;
  float edge = r + ( n - 0.5 ) * 0.26;
  float cover = 1.0 - smoothstep( 0.80, 0.98, edge );
  float ang = atan( vQ.y, vQ.x );
  float pull = smoothstep( 1.0, 0.1, r );
  float ta = fract( uT * 0.16 ), tb = fract( uT * 0.16 + 0.5 );
  float swirl = pull * 1.5;
  vec2 dir = r > 0.001 ? vQ / r : vec2( 0.0 );
  vec2 tan2 = vec2( -dir.y, dir.x );
  vec2 fa = vW + ( dir + tan2 * 0.7 ) * ta * 0.9 * ( 0.35 + pull );
  vec2 fb = vW + ( dir + tan2 * 0.7 ) * tb * 0.9 * ( 0.35 + pull );
  float mixer = abs( ta * 2.0 - 1.0 );
  vec3 sand = mix( texture2D( uMap, fa * 0.5 ).rgb, texture2D( uMap, fb * 0.5 + 0.37 ).rgb, mixer );
  vec3 nt = mix( texture2D( uNor, fa * 0.5 ).xyz, texture2D( uNor, fb * 0.5 + 0.37 ).xyz, mixer ) * 2.0 - 1.0;
  // Rings winding down into it.
  float w = r * 17.0 + ang + uT * 1.6 + ( n - 0.5 ) * 5.0;
  float ring = sin( w ) * smoothstep( 0.05, 0.25, r ) * smoothstep( 1.0, 0.72, r );
  float slope = cos( w ) * smoothstep( 0.05, 0.25, r ) * smoothstep( 1.0, 0.72, r );
  float deep = smoothstep( 0.95, 0.0, r );
  // Wet sand is the same sand with the light gone out of it, not a new colour.
  sand = mix( vec3( dot( sand, vec3( 0.33 ) ) ) * vec3( 1.10, 1.0, 0.84 ), sand, 0.45 );
  vec3 wetc = sand * mix( vec3( 0.66, 0.62, 0.57 ), vec3( 0.21, 0.185, 0.16 ), smoothstep( 0.0, 0.9, deep ) );
  diffuseColor.rgb = wetc * ( 1.0 + ring * 0.17 );
  // The funnel is only here, in the normal: it leans inward, so the near side
  // catches the sky and the far side goes dark.
  pNor = normalize( vec3( nt.xy * 0.7 + dir * ( slope * 0.13 - 0.46 * deep * smoothstep( 0.0, 0.25, r ) ), 1.0 ) );
  pRough = mix( 0.70, 0.40, smoothstep( 0.9, 0.4, r ) );
  diffuseColor.a = cover * vFade;
#endif
  if ( diffuseColor.a < 0.01 ) discard;
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pRough;')
      // The ground faces up, so its tangent frame is just the world axes.
      .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( pNor.x, pNor.z, pNor.y, 0.0 ) ).xyz );');
  };
  mat.customProgramCacheKey = () => `emeem-patch-${kind}`;
  mat.userData.u = u;
  return track(mat);
}

/* ================================================================== factory */

const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _eul = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _min = new THREE.Vector3();
const _max = new THREE.Vector3();
const _hits = [];
const _bm = { a: 0, b: 0, w: 0 };
const _tint = new THREE.Color();
const _proj = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _ball = new THREE.Sphere();

/**
 * @param {object} ctx game context. ctx.world may still be null here.
 * @returns {{group:THREE.Group, update:Function, reset:Function}}
 */
export function createHazards(ctx) {
  const state = ctx.state;
  const bus = ctx.bus;
  const S = state.hazards;
  const group = new THREE.Group();
  group.name = 'hazards';

  // ---------------------------------------------------------------- drawing
  const surface = createSurface({ scale: 1.3, bump: 0.008, grime: 0.3 });
  const mudMat = createPatch(0);
  const sandMat = createPatch(1);
  const quad = new THREE.PlaneGeometry(2.3, 2.3);
  quad.rotateX(-Math.PI / 2);

  const MAX_PATCH = 14;
  const batches = {
    thorns: createBatch(group, MAX_PATCH, 'hz-thorns'),
    mud: createBatch(group, MAX_PATCH, 'hz-mud'),
    quicksand: createBatch(group, MAX_PATCH, 'hz-quicksand'),
    vents: createBatch(group, MAX_PATCH, 'hz-vents'),
    rock: createBatch(group, 34, 'hz-rock'),
  };
  const batchList = Object.values(batches);
  // No cast shadow: a tangle of threads makes a shimmering shadow and doubles its
  // cost. The soft dark laid under each one in draw() does the job better.
  batches.thorns.setParts([{ geometry: buildBramble(91), material: surface, receive: true }]);
  batches.mud.setParts([{ geometry: quad, material: mudMat, receive: true, order: 1 }]);
  batches.quicksand.setParts([{ geometry: quad, material: sandMat, receive: true, order: 1 }]);
  batches.vents.setParts([{ geometry: buildVent(), material: surface, receive: true }]);
  batches.rock.setParts([{ geometry: fallbackRock(), material: surface, cast: true }]);

  const soft = createBillboards(group, 260, 'hz-soft');

  const ready = Promise.all([
    loadModel('rock.glb', 1.5).catch(() => null),
    loadTexture('mud_diff.webp', { srgb: true }), loadTexture('mud_nor.webp'),
    loadTexture('sand_diff.webp', { srgb: true }), loadTexture('sand_nor.webp'),
  ]).then(([rock, md, mn, sd, sn]) => {
    if (rock) {
      // The scan is desert sandstone. Pulled toward the grey of this range.
      for (const p of rock) if (p.material.color) p.material.color.setRGB(0.50, 0.60, 0.74);
      batches.rock.setParts(rock.map((p) => ({ ...p, cast: true })));
    }
    if (md) mudMat.userData.u.uMap.value = md;
    if (mn) mudMat.userData.u.uNor.value = mn;
    if (sd) sandMat.userData.u.uMap.value = sd;
    if (sn) sandMat.userData.u.uNor.value = sn;
    return warmUp(ctx, group);
  });

  // -------------------------------------------------------- which are allowed

  /** Is this hazard in play right now? A level's list beats the tier ladder. */
  function on(kind) {
    if (S.enabled) return S.enabled.has(kind);
    if (state.mode === 'campaign') return true;
    return state.levelIndex >= H[kind].tier;
  }

  // -------------------------------------------------------------- placement

  /**
   * @type {Array<{active:boolean, key:number, kind:string, x:number, z:number,
   *               r:number, rot:number, grow:number, seed:number, checked:boolean}>}
   */
  const spots = [];
  for (let i = 0; i < 40; i++) {
    spots.push({ active: false, key: 0, kind: 'mud', x: 0, z: 0, r: 1, rot: 0, grow: 0, seed: 0, checked: false, power: 0 });
  }
  const CELL = H.cell;
  /** How far up-screen cells are filled. Inside the streamed ring by a chunk. */
  const REACH = 76;
  const cellKey = (cx, cz) => (cx + 8192) * 32768 + (cz + 16384);
  let scanT = 0;

  function empty(x0, x1, z0, z1, top) {
    _min.set(x0, GY + 0.05, z0);
    _max.set(x1, GY + top, z1);
    if (ctx.world.queryAABB(_min, _max, _hits).length) return false;
    // Flat ground only: a patch laid level through a dune would be inside it.
    for (let i = 0; i < 9; i++) {
      if (ctx.world.sampleGroundY(x0 + (x1 - x0) * (i % 3) * 0.5, z0 + (z1 - z0) * Math.floor(i / 3) * 0.5) > GY + 0.03) return false;
    }
    return true;
  }

  /**
   * Can a patch of radius r lie here? Nothing standing in it, dry, and with a
   * lane of open ground beside it that you can take instead.
   */
  function fits(x, z, r) {
    const w = ctx.world;
    if (!w) return false;
    if (w.inFallsVoid && w.inFallsVoid(x, z, r + 0.5)) return false;
    if (carKeep(x, z, r)) return false;      // [cars] nor under one, nor in its way out
    if (w.iceAt && (w.iceAt(x, z) > 0 || w.iceAt(x, z + r + 2) > 0 || w.iceAt(x, z - r - 2) > 0)) return false;      // [ice] nothing soft in it, and nothing at the edge that you could slide into
    if (w.waterAt) {
      const k = r + 0.8;
      if (w.waterAt(x, z) > 0 || w.waterAt(x + k, z) > 0 || w.waterAt(x - k, z) > 0
        || w.waterAt(x, z + k) > 0 || w.waterAt(x, z - k) > 0) return false;
    }
    const c = r * 0.82;
    if (!empty(x - c, x + c, z - c, z + c, 2.4)) return false;
    const L = H.lane;
    return empty(x + r, x + r + L, z - r, z + r, 1.6) || empty(x - r - L, x - r, z - r, z + r, 1.6);
  }

  function near(x, z, r) {
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (s.active && (s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + r) ** 2) return true;
    }
    // A rock on its way down, or lying where it landed.
    for (let i = 0; i < rocks.length; i++) {
      const k = rocks[i];
      if (k.state && (k.x - x) ** 2 + (k.z - z) ** 2 < (2 + r) ** 2) return true;
    }
    return false;
  }

  /**
   * Takes up whatever lies within r metres of a point. A level places its quest
   * items after the ground was laid, and the item wins: a gate standing in a
   * steam vent is a mess, and a key in quicksand is a trap nobody set. The cell
   * rolls again later and near() on the other side keeps it clear.
   */
  function clear(x, z, r) {
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (s.active && s.key >= 0 && (s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + r) ** 2) s.active = false;
    }
  }

  function hasKey(key) {
    for (let i = 0; i < spots.length; i++) if (spots[i].active && spots[i].key === key) return true;
    return false;
  }

  /** mulberry32 again, but reseedable in place: this runs a hundred times a
   *  second while cells scroll past, and a closure per cell is garbage. */
  let rngState = 0;
  function rng() {
    rngState = (rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Rolls one cell. Same coordinates, same answer, every time. */
  function fillCell(cx, cz, fresh) {
    const key = cellKey(cx, cz);
    if (hasKey(key)) return;
    rngState = hash2(cx, cz, 5077) | 0;
    if (rng() > H.fill) return;
    const pick = rng(), sizeRoll = rng(), rot = rng() * TAU, seed = rng();
    const p = state.player.pos;
    for (let t = 0; t < 4; t++) {
      // Kept off the cell's edge, so two neighbours can never touch.
      const x = (cx + 0.22 + rng() * 0.56) * CELL;
      const z = (cz + 0.22 + rng() * 0.56) * CELL;
      // The start of a run is a place to find your feet.
      if (Math.hypot(x - state.spawn.x, z - state.spawn.z) < H.clearSpawn) continue;
      if (!fresh && Math.hypot(x - p.x, z - p.z) < H.freshDistance) return;
      // (Where the town ends at its park and the sand at the sea wall, that is where it ends for a street cover too.)
      const biome = BIOME_NAMES[wayOn(x, z, state.env) ? placeAt(x, z) : biomeAt(x, z, _bm)];
      // Walk the kinds this biome has; what is left over is a cell with none.
      let roll = pick, kind = '';
      for (let i = 0; i < PLACED.length; i++) {
        const share = H[PLACED[i]].share[biome] || 0;
        if (roll < share) { kind = PLACED[i]; break; }
        roll -= share;
      }
      if (!kind || !on(kind)) return;
      const K = H[kind];
      const r = kind === 'vents' ? K.radius : K.radius[0] + sizeRoll * (K.radius[1] - K.radius[0]);
      if (!fits(x, z, r)) continue;
      if (ctx.pickups && ctx.pickups.near && ctx.pickups.near(x, z, r + 2.2)) continue;
      if (!fresh && ctx.friends && ctx.friends.near(x, z, r + 2.2)) continue;      // [friends] nor under somebody's feet
      let s = null;
      for (let i = 0; i < spots.length; i++) if (!spots[i].active) { s = spots[i]; break; }
      if (!s) return;
      s.active = true; s.key = key; s.kind = kind; s.x = x; s.z = z; s.r = r;
      s.rot = rot; s.seed = seed; s.grow = fresh ? 1 : 0; s.checked = false; s.power = 0;
      return;
    }
  }

  /** Lets go of what is behind you and rolls the cells ahead. */
  function scan(fresh) {
    const p = state.player.pos;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (!s.active) continue;
      if (s.z > p.z + 34 || s.z < p.z - REACH - 30 || Math.abs(s.x - p.x) > 62) { s.active = false; continue; }
      // A level that sets its list after the run has begun still gets its list.
      // Only a list does this: a tier lost to an amaam must not make the ground
      // you are looking at vanish. Negative keys were put there by hand.
      if (s.key >= 0 && S.enabled && !S.enabled.has(s.kind)) { s.active = false; continue; }
      if (!s.checked && Math.hypot(s.x - p.x, s.z - p.z) < 46) {
        // It was laid while the ground under it was still arriving. By this
        // range the ground is there; if something grew in the way, give up.
        s.checked = true;
        if (!fits(s.x, s.z, s.r)) { s.active = false; s.key = 0; }
      }
    }
    const c0 = Math.floor((p.x - 46) / CELL), c1 = Math.floor((p.x + 46) / CELL);
    const r0 = Math.floor((p.z - REACH) / CELL), r1 = Math.floor((p.z + 16) / CELL);
    for (let cz = r1; cz >= r0; cz--) for (let cx = c0; cx <= c1; cx++) fillCell(cx, cz, fresh);
  }

  // ------------------------------------------------------------------ steam

  /**
   * How hard a vent is blowing at time t: 0.10 idle, a visible build, then 1.
   * A pure function of the clock, so a puff can ask what the vent was doing at
   * the moment it left, and a level can be learned by its beat.
   */
  function ventPower(s, t) {
    const V = H.vents;
    const ph = ((t + s.seed * V.period) % V.period + V.period) % V.period;
    const quiet = V.period - V.blast - V.warn;
    if (ph < quiet) return 0.10;
    if (ph < quiet + V.warn) return 0.16 + 0.24 * ((ph - quiet) / V.warn);
    return 1;
  }

  // ------------------------------------------------------------------ rocks

  /** @type {Array<{state:number,x:number,z:number,t:number,rx:number,ry:number,size:number}>} */
  const rocks = [];
  for (let i = 0; i < 5; i++) rocks.push({ state: 0, x: 0, z: 0, t: 0, rx: 0, ry: 0, size: 1, seed: 0, high: 0 });
  let rockT = 2;
  const G = Math.abs(CONFIG.player.gravity);
  /** Released at the height that takes exactly `warn` seconds to fall. */
  const DROP = 0.5 * G * H.rocks.warn * H.rocks.warn;
  const SHARDS = 6;
  const LINGER = 2.4;

  function dropRock(x, z) {
    let k = null;
    for (let i = 0; i < rocks.length; i++) if (rocks[i].state === 0) { k = rocks[i]; break; }
    if (!k) return null;
    k.state = 1; k.x = x; k.z = z; k.t = 0; k.high = 0;
    k.rx = Math.random() * TAU; k.ry = Math.random() * TAU; k.size = 0.85 + Math.random() * 0.4; k.seed = (Math.random() * 1e6) | 0;
    return k;
  }

  function aimRock() {
    const p = state.player.pos, v = state.player.vel, m = state.monster;
    // Some come down on the Protector, so you learn that they can.
    if (Math.random() < H.rocks.atMonster && m.distanceToPlayer < 28) {
      const lead = H.rocks.warn;
      const x = m.pos.x + m.vel.x * lead, z = m.pos.z + m.vel.z * lead;
      if (rockFits(x, z)) return dropRock(x, z);
    }
    for (let t = 0; t < 5; t++) {
      // Where you will be if you do not react - and then off it by a little, so
      // standing still is not the answer either.
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 2.6;
      const x = p.x + v.x * H.rocks.warn * 0.92 + Math.cos(a) * r;
      const z = p.z + v.z * H.rocks.warn * 0.92 + Math.sin(a) * r;
      if (rockFits(x, z)) return dropRock(x, z);
    }
    return null;
  }
  function rockFits(x, z) {
    const w = ctx.world;
    if (!w) return false;
    if (BIOME_NAMES[biomeAt(x, z, _bm)] !== 'mountain') return false;
    if (w.waterAt && w.waterAt(x, z) > 0) return false;
    if (w.iceAt && w.iceAt(x, z) > 0) return false;      // [ice] nobody can dodge out there
    if (w.inFallsVoid && w.inFallsVoid(x, z, 1)) return false;
    // Never on the two people out for a walk, nor near enough to make them jump.
    if (ctx.friends && ctx.friends.near(x, z, 6)) return false;
    return empty(x - 0.6, x + 0.6, z - 0.6, z + 0.6, 3);
  }

  function impact(k) {
    k.state = 2; k.t = 0;
    const p = state.player, m = state.monster;
    let on = false;                                   // it goes on to him from here
    let dx = p.pos.x - k.x, dz = p.pos.z - k.z;
    let d = Math.hypot(dx, dz);
    // Felt from a distance, a jolt up close.
    const near01 = Math.max(0, 1 - d / 16);
    if (near01 > 0) bus.emit('shake', { amount: H.rocks.shake * near01 * near01 });
    // [cars] On a car it is the car that takes it, and that counts as a crash.
    if (p.car) { if (ctx.cars.struck(k.x, k.z)) bus.emit('hazard', { kind: 'rocks', target: 'car' }); }
    else if (d < H.rocks.hitRadius && p.pos.y < 1.3 && !p.boat) {
      if (d < 0.05) { dx = 0; dz = 1; d = 1; }
      dx /= d; dz /= d;
      // Never INTO the Protector's arms: that would be a kill with extra steps.
      const mx = m.pos.x - p.pos.x, mz = m.pos.z - p.pos.z, md = Math.hypot(mx, mz);
      if (md < 9 && md > 0.01) {
        const toward = (dx * mx + dz * mz) / md;
        if (toward > 0) { dx -= (mx / md) * toward; dz -= (mz / md) * toward; }
        const l = Math.hypot(dx, dz);
        if (l > 0.05) { dx /= l; dz /= l; } else { dx = -mz / md; dz = mx / md; }
      }
      p.vel.x = dx * H.rocks.knock;
      p.vel.z = dz * H.rocks.knock;
      p.vel.y = H.rocks.pop;
      p.grounded = false;
      // The shield is over the hand, so it takes the stone, and a stone breaks it.
      const broke = state.power.shield > 0;
      if (broke) { state.power.shield = 0; bus.emit('shieldbreak', { x: p.pos.x, z: p.pos.z, by: 'rocks' }); }
      bus.emit('hazard', { kind: 'rocks', target: 'player', shield: broke });
      if (!broke) bus.emit('shake', { amount: 0.5 });       // the shield's own jolt is the bigger one
      // HIM RIGHT BEHIND YOU. What bounces off you lands on his head, and that is
      // worth a good few metres. He sees it coming and stops, or he would have you
      // while it is in the air.
      on = md < H.rocks.onward && state.mode !== 'learn';
      if (on) { k.state = 3; k.x = p.pos.x; k.z = p.pos.z; m.stunT = Math.max(m.stunT, H.rocks.hop + 0.1); m.knockX = m.knockZ = 0; m.speed *= 0.3; if (topples()) state.camera.show = H.rocks.hop + H.rocks.show; }
    }
    if (!on && Math.hypot(m.pos.x - k.x, m.pos.z - k.z) < H.rocks.hitRadius + 0.7 * m.scale) strike(k);
  }

  /**
   * A STONE ON HIS HEAD. He goes over on his back, bumps it again on the ground,
   * sits up, holds it, and only then gets to his feet. For a while after that he
   * keeps his arms up: a second one only staggers him.
   */
  let sure = 0;
  const topples = () => sure <= 0 && !(state.monster.sitT > 0) && state.mode !== 'learn';
  function strike(k) {
    const m = state.monster, p = state.player.pos;
    let x = m.pos.x - k.x, z = m.pos.z - k.z, d = Math.hypot(x, z);
    if (k.state === 3 || d < 0.05) { x = m.pos.x - p.x; z = m.pos.z - p.z; d = Math.hypot(x, z) || 1; }      // away from you
    m.stunT = Math.max(m.stunT, H.rocks.stagger);
    m.knockX = x / d * 9; m.knockZ = z / d * 9;
    m.speed *= 0.4;
    if (topples()) {
      sure = H.rocks.sure + H.rocks.sit;
      const push = k.state === 3 ? 0.12 : 0.45;        // where he is, if it came by way of you: see camera.show
      m.knockX *= push; m.knockZ *= push;
      m.sitT = H.rocks.sit + CONFIG.ice.protector.rise;
      m.bonkT = 1e-3; m.speed = 0;
      bus.emit('bonk', { x: m.pos.x, z: m.pos.z });
    }
    bus.emit('hazard', { kind: 'rocks', target: 'monster' });
  }
  /** Where his head is, as he stands. */
  const headY = () => state.monster.pos.y + 2.95 * state.monster.scale;

  // ------------------------------------------------------------------- step

  let drainT = 0;
  let hopped = false;
  bus.on('jump', () => { hopped = true; });

  function step(dt) {
    const p = state.player, m = state.monster;
    scanT -= dt;
    if (scanT <= 0) { scanT = 0.35; scan(false); }

    let pMul = 1, mMul = 1, inside = '', sinking = false;
    const footed = !p.boat && p.pos.y < GY + 0.30;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (!s.active) continue;
      s.grow = Math.min(1, s.grow + dt * 1.4);
      const K = H[s.kind];
      const dx = p.pos.x - s.x, dz = p.pos.z - s.z;
      const d2 = dx * dx + dz * dz;
      const mdx = m.pos.x - s.x, mdz = m.pos.z - s.z;
      const md2 = mdx * mdx + mdz * mdz;

      if (s.kind === 'vents') {
        const pow = ventPower(s, state.time);
        if (pow >= 1) {
          // [cars] Two thirds of a ton does not fly. It gets a good shaking.
          if (p.car) { if (d2 < (s.r + 1.1) ** 2) ctx.cars.steam(); }
          else if (footed && p.vel.y <= 0.01 && d2 < (s.r + 0.15) ** 2) {
            // THE LAUNCH. Straight up, and whatever way you were already going:
            // it is a jump three times over for anyone who times it.
            p.vel.y = Math.sqrt(2 * G * K.launch);
            p.grounded = false;
            bus.emit('hazard', { kind: 'vents', target: 'player' });
          }
          if (md2 < (s.r + 0.6 * m.scale) ** 2) mMul = Math.min(mMul, K.monsterSlow);
        }
        continue;
      }
      // A little inside the drawn edge, so it never catches you for brushing it.
      if (md2 < s.r * s.r) mMul = Math.min(mMul, K.monsterSlow);
      if (!footed || d2 > (s.r * 0.88) ** 2) continue;
      if (s.kind === 'quicksand') {
        sinking = true;
        const q = lerp(K.slowStart, K.slowEnd, S.sink);
        if (q < pMul) { pMul = q; inside = 'quicksand'; }
      } else if (K.slow < pMul) { pMul = K.slow; inside = s.kind; }
    }

    // --- quicksand: the longer the deeper, and a jump tears you out of it
    if (hopped) S.sink = 0;
    else if (sinking && p.grounded) S.sink = Math.min(1, S.sink + dt / H.quicksand.sinkTime);
    else S.sink = Math.max(0, S.sink - dt * 2.5);
    hopped = false;

    // --- thorns: a point for every whole second in them
    if (inside === 'thorns') {
      drainT += dt * H.thorns.drain;
      if (drainT >= 1) {
        drainT -= 1;
        const lost = ctx.addScore(-1);
        bus.emit('hazard', { kind: 'thorns', target: 'player', points: lost });
      }
    } else {
      // Forgiven slowly, not at once: hopping in and out is not a dodge.
      drainT = Math.max(0, drainT - dt * 0.5);
    }

    if (inside !== S.inside) {
      S.inside = inside;
      if (inside) bus.emit('hazard', { kind: inside, target: 'player', enter: true });
    }
    S.playerMul = pMul;
    S.monsterMul = mMul;

    // --- rocks
    if (on('rocks')) {
      rockT -= dt;
      if (rockT <= 0) {
        const E = H.rocks.every;
        rockT = E[0] + Math.random() * (E[1] - E[0]);
        if (!p.boat && BIOME_NAMES[biomeAt(p.pos.x, p.pos.z, _bm)] === 'mountain') aimRock();
      }
    }
    for (let i = 0; i < rocks.length; i++) {
      const k = rocks[i];
      if (k.state === 0) continue;
      k.t += dt;
      if (k.state === 1 && k.t >= H.rocks.warn) impact(k);
      else if (k.state === 3 && k.t >= H.rocks.hop) { strike(k); k.high = headY(); k.x = state.monster.pos.x; k.z = state.monster.pos.z; k.state = 2; k.t = 0; }
      else if (k.state === 2 && k.t >= LINGER) k.state = 0;
    }
    sure = Math.max(0, sure - dt);
    if (state.camera.show > 0) state.camera.show = Math.max(0, state.camera.show - dt);
  }

  /**
   * The run is over but the picture is not: the death camera holds on this
   * ground for three seconds, and a boulder stopped in mid-air is the first
   * thing you would look at. What was falling lands, harmlessly, and settles.
   */
  function settleRocks(dt) {
    for (let i = 0; i < rocks.length; i++) {
      const k = rocks[i];
      if (k.state === 0) continue;
      k.t += dt;
      if ((k.state === 1 && k.t >= H.rocks.warn) || k.state === 3) { k.state = 2; k.t = 0; }
      else if (k.state === 2 && k.t >= LINGER) k.state = 0;
    }
  }

  // ------------------------------------------------------------------- draw

  let clock = 0;
  /** Seconds since the run's own clock stopped. Steam runs on the run's clock,
   *  so that its beat is the beat you are launched on, and on this after it. */
  let after = 0;
  function draw(dt) {
    const t = state.time + after;
    for (let i = 0; i < batchList.length; i++) batchList[i].begin();
    soft.begin();

    // Steam and dust are lit by the sky they are in, so they take its colour:
    // white at noon, a dull red under the Protector's.
    const fog = ctx.scene.fog;
    _tint.setRGB(0.86, 0.88, 0.90);
    if (fog) _tint.lerp(fog.color, 0.45);
    const dull = 1 - 0.55 * state.dread;
    const sr = _tint.r * dull, sg = _tint.g * dull, sb = _tint.b * dull;

    // A batch is one draw call whatever is in it, so three.js cannot cull inside
    // it. Most cells either side of the path are off screen; leaving them out
    // here is most of the vertex work saved. The margin covers the camera having
    // moved on since the matrices it is judged by.
    _proj.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_proj);

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (!s.active) continue;
      // Steam stands taller than it is wide.
      const tall = s.kind === 'vents' ? 2.4 : 0;
      _ball.center.set(s.x, GY + tall, s.z);
      _ball.radius = s.r + tall + 1.5;
      if (!_frustum.intersectsSphere(_ball)) continue;
      const g = s.grow * s.grow * (3 - 2 * s.grow);
      if (s.kind === 'thorns') {
        // Rustles when something is wading through it.
        const p = state.player.pos;
        const stir = S.inside === 'thorns' && (p.x - s.x) ** 2 + (p.z - s.z) ** 2 < s.r * s.r ? 1 : 0;
        const wob = Math.sin(clock * 1.3 + s.seed * 9) * 0.008 + stir * Math.sin(clock * 27) * 0.018;
        _mat.compose(_pos.set(s.x, GY, s.z), _quat.setFromEuler(_eul.set(wob, s.rot, wob)),
          _scl.set(s.r, s.r * (0.86 + s.seed * 0.22) * g, s.r));
        batches.thorns.push(_mat);
        // The dark under it. Soft, so it reads as depth and not as a mat.
        soft.push(s.x, GY + 0.02, s.z, s.r * 1.22, 0.012, 0.010, 0.008, 0.72 * g, GLOW, 0, 0, true);
      } else if (s.kind === 'vents') {
        const pow = ventPower(s, t);
        const rattle = pow > 0.15 && pow < 1 ? Math.sin(clock * 61) * 0.012 : 0;
        _mat.compose(_pos.set(s.x, GY + 0.004 + Math.max(0, rattle), s.z),
          _quat.setFromEuler(_eul.set(rattle, s.rot, 0)), _scl.set(s.r, s.r, s.r));
        batches.vents.push(_mat);
        drawSteam(s, t, sr, sg, sb);
      } else {
        // Y scale carries the fade; see createPatch.
        _mat.compose(_pos.set(s.x, GY + 0.012, s.z), _quat.setFromEuler(_eul.set(0, s.rot, 0)), _scl.set(s.r, Math.max(0.001, g), s.r));
        batches[s.kind].push(_mat);
        if (s.kind === 'quicksand' && S.inside === 'quicksand') {
          // It gives around whatever is going down in it.
          const p = state.player.pos;
          if ((p.x - s.x) ** 2 + (p.z - s.z) ** 2 < s.r * s.r) {
            soft.push(p.x, GY + 0.03, p.z, 0.75 + S.sink * 0.35, 0.05, 0.035, 0.022, 0.30 + 0.45 * S.sink, GLOW, 0, 0, true);
          }
        }
      }
    }

    for (let i = 0; i < rocks.length; i++) if (rocks[i].state) drawRock(rocks[i], sr, sg, sb);

    mudMat.userData.u.uT.value = clock;
    sandMat.userData.u.uT.value = clock;
    for (let i = 0; i < batchList.length; i++) batchList[i].end();
    soft.end();
    void dt;
  }

  const PUFFS = 18, PUFF_LIFE = 1.05;
  function drawSteam(s, t, r, g, b) {
    const warm = ventPower(s, t);
    // Heat in the pit: the warning before the blow.
    if (warm > 0.15) soft.push(s.x, GY + 0.10, s.z, s.r * 0.95, 1.0, 0.42, 0.14, warm < 1 ? warm * 2.6 : 0.8, GLOW, 1, 0, true);
    for (let i = 0; i < PUFFS; i++) {
      const a = (t / PUFF_LIFE + i / PUFFS + s.seed) % 1;
      const pow = ventPower(s, t - a * PUFF_LIFE);   // as it was when this left
      const ease = 1 - (1 - a) * (1 - a);
      const top = pow >= 1 ? 4.3 : 0.7 + pow * 2.2;
      const w = vnoise1(i * 7.3 + s.seed * 50) - 0.5, v = vnoise1(i * 3.1 + s.seed * 90) - 0.5;
      const spread = s.r * (0.55 + a * (pow >= 1 ? 0.8 : 1.2));
      const size = (pow >= 1 ? 0.55 + a * 1.35 : 0.24 + a * 0.60);
      const alpha = (pow >= 1 ? 0.72 : 0.12 + pow * 0.70) * Math.min(1, a * 9) * (1 - a) ** 0.9;
      soft.push(s.x + w * spread, GY + 0.12 + ease * top, s.z + v * spread, size,
        r, g, b, alpha, i & 1 ? PUFF : PUFF2, 0, i * 2.1 + a * (w > 0 ? 1.4 : -1.4), false);
    }
  }
  /** Cheap repeatable 0..1 from a float. */
  function vnoise1(x) { const s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s); }

  function drawRock(k, r, g, b) {
    if (k.state === 1) {
      const u = Math.min(1, k.t / H.rocks.warn);
      const y = GY + DROP * (1 - u * u) + 0.45;
      _mat.compose(_pos.set(k.x, y, k.z), _quat.setFromEuler(_eul.set(k.rx + k.t * 3.1, k.ry + k.t * 1.7, 0)), _scl.setScalar(k.size));
      batches.rock.push(_mat);
      // THE SHADOW. Wide and faint from high up, small and black at the end -
      // which is what a shadow does, and reads as a countdown.
      const R = k.size;
      soft.push(k.x, GY + 0.05, k.z, R * lerp(3.0, 1.55, u), 0, 0, 0, lerp(0.42, 0.92, u), GLOW, 0, 0, true);
      soft.push(k.x, GY + 0.055, k.z, R * lerp(1.9, 1.0, u), 0, 0, 0, lerp(0.25, 0.95, u * u), GLOW, 0, 0, true);
      // Grit coming down ahead of it.
      for (let i = 0; i < 7; i++) {
        const a = (k.t * 1.9 + i / 7) % 1;
        soft.push(k.x + (vnoise1(k.seed + i) - 0.5) * 1.7, GY + 3.4 * (1 - a * a), k.z + (vnoise1(k.seed + i * 5) - 0.5) * 1.7,
          0.11 + 0.11 * vnoise1(i + k.seed), 0.11, 0.09, 0.07, 0.95 * u, SPARK, 0, 0, false);
      }
      return;
    }
    if (k.state === 3) {
      // Off you and on to him, in one bounce.
      const m = state.monster.pos, u = Math.min(1, k.t / H.rocks.hop);
      const y = lerp(GY + 1.2, headY(), u) + 1.5 * Math.sin(Math.PI * u);
      _mat.compose(_pos.set(lerp(k.x, m.x, u), y, lerp(k.z, m.z, u)), _quat.setFromEuler(_eul.set(k.rx - k.t * 11, k.ry, k.t * 5)), _scl.setScalar(k.size * 0.92));
      batches.rock.push(_mat);
      soft.push(lerp(k.x, m.x, u), GY + 0.05, lerp(k.z, m.z, u), k.size * 1.5, 0, 0, 0, 0.55, GLOW, 0, 0, true);
      return;
    }
    // Broken. The pieces skid out, settle, and sink away. (On his head it breaks up there.)
    const fall = k.high ? Math.max(0, k.high * (1 - 9 * k.t * k.t)) : 0;
    const u = k.t / LINGER;
    const out = 1 - Math.exp(-k.t * 5.5);
    const sink = smooth(0.55, 1, u);
    for (let i = 0; i < SHARDS; i++) {
      const a = (i / SHARDS) * TAU + vnoise1(k.seed + i) * 0.8;
      const reach = (0.6 + vnoise1(k.seed + i * 3) * 1.1) * k.size;
      const size = k.size * (0.30 + vnoise1(k.seed + i * 9) * 0.26);
      const hop = Math.max(0, Math.sin(Math.min(1, k.t * 2.6) * Math.PI)) * (0.45 + vnoise1(k.seed + i * 13) * 0.55);
      _mat.compose(
        _pos.set(k.x + Math.cos(a) * reach * out, GY + fall + size * 0.28 + hop - sink * size * 1.1, k.z + Math.sin(a) * reach * out),
        _quat.setFromEuler(_eul.set(i * 1.9 + out * 4, i * 2.7, i + out * 3)), _scl.setScalar(size),
      );
      batches.rock.push(_mat);
    }
    // Dust: low, wide and quick.
    if (k.t < 1.3) {
      const d = k.t / 1.3;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU + k.seed;
        const reach = (0.5 + 1.7 * (1 - Math.exp(-k.t * 4.5))) * (0.75 + 0.5 * vnoise1(k.seed + i));
        soft.push(k.x + Math.cos(a) * reach, GY + k.high * (1 - 0.5 * d) + 0.25 + d * (0.5 + 0.5 * vnoise1(i * 5 + k.seed)), k.z + Math.sin(a) * reach,
          0.45 + d * 1.0, r * 0.74, g * 0.66, b * 0.56, 0.55 * (1 - d) * (1 - d), i & 1 ? PUFF : PUFF2, 0, a + d, false);
      }
    }
    // The mark it leaves.
    if (!k.high) soft.push(k.x, GY + 0.03, k.z, k.size * 1.5, 0.02, 0.017, 0.014, 0.6 * (1 - smooth(0.6, 1, u)), GLOW, 0, 0, true);
  }

  // ----------------------------------------------------------------- public

  let lastTier = -1;
  function update(dt, c) {
    void c;
    clock += dt;
    syncEnv(ctx.scene, ctx.renderer);
    if (state.phase === 'playing') {
      // A new tier can bring in a new hazard: look at the ground again at once.
      if (state.levelIndex !== lastTier) { lastTier = state.levelIndex; scanT = 0; }
      after = 0;
      step(dt);
    } else {
      after += dt;
      settleRocks(dt);
    }
    draw(dt);
  }

  function reset() {
    for (let i = 0; i < spots.length; i++) { spots[i].active = false; spots[i].key = 0; }
    for (let i = 0; i < rocks.length; i++) rocks[i].state = 0;
    rockT = 2.5;
    sure = 0;
    state.camera.show = 0;
    drainT = 0;
    after = 0;
    hopped = false;
    lastTier = state.levelIndex;
    scanT = 0.35;
    // Fully grown, right up to the clear circle: there is nothing on screen yet
    // for it to pop into.
    if (ctx.world) scan(true);
  }

  if (ctx.scene) ctx.scene.add(group);

  return {
    group, update, reset,
    /** Resolves when the rock and the ground textures are in and every shader is
     *  compiled. Nothing has to wait for it. */
    ready,
    /** Compile again, after changing the lights, the fog or the environment. */
    warm: () => warmUp(ctx, group),
    /** True if a hazard comes within r metres of a point. */
    near,
    /** Takes up every hazard within r metres of a point. */
    clear,
    /** Is this kind in play right now, by level list or by tier? */
    on,
    /** For the suites: put one exactly here, or drop a rock exactly there. */
    place: (kind, x, z, r) => {
      if (kind === 'rocks') return dropRock(x, z);
      for (let i = 0; i < spots.length; i++) {
        const s = spots[i];
        if (s.active) continue;
        s.active = true; s.key = -1 - i; s.kind = kind; s.x = x; s.z = z;
        s.r = r || (kind === 'vents' ? H.vents.radius : H[kind].radius[1]);
        s.rot = 0.4; s.seed = 0; s.grow = 1; s.checked = true;
        return s;
      }
      return null;
    },
    ventPower,
    spots, rocks,                                         // [friends] what the walkers go round
    debug: () => ({
      spots: spots.filter((s) => s.active).map((s) => ({ kind: s.kind, x: s.x, z: s.z, r: s.r })),
      rocks: rocks.filter((k) => k.state).map((k) => ({ state: k.state, x: k.x, z: k.z, t: k.t })),
      batches: Object.fromEntries(Object.entries(batches).map(([k, b]) => [k, b.count])),
      soft: soft.count,
    }),
  };
}
