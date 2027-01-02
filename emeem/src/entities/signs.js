import * as THREE from 'three';
import { FIELD } from '../world/ground.js';
import { giveMatter, grain } from '../engine/matter.js';
import { patchOf } from '../engine/atmosphere.js';
import { lay, picture as cut } from '../learn/glyphs.js';
import { dressOf, stoneOf, footOf, ROUND, DISH } from '../learn/stones.js';

/**
 * entities/signs.js - the stones of Learn mode.
 *
 * A river pebble as tall as you, stood on its edge, with a dish of white enamel
 * let into the face of it and the number or the letter cut into the enamel. An
 * emeem sits on top. Run up to it and the emeem jumps into your hand, and the
 * stone goes back into the ground.
 *
 * They are big because they are read by somebody who is running and who reads
 * slowly, off a screen the size of a hand: fifteen metres from the camera a sign
 * has to be as high as a line of large print. Nearer by they are a little
 * smaller, so that they never stand in the way; nobody sees them shrink, because
 * they are coming nearer all the while. And they turn to you.
 *
 * A figure or two go on a round one. What is longer, a word or 452, goes on a long
 * one, such as lie across a brook for somebody to step on, and a fraction on a tall
 * one that stands on its end; learn/stones.js says which, and how large. It is the
 * same pebble every time, pulled apart in the middle, so that its ends and its rim
 * stay what the water made of them.
 *
 * All the stones are one draw, and their signs are one stack of little pictures
 * that say how far every point is from the edge of the cut. Those are worked out
 * here, one a frame, from the strokes in learn/glyphs.js: no font, no download,
 * and the edge is as sharp at two metres as at twenty.
 *
 * Nothing in here knows what a sign means. learn/play.js does.
 */

const MANY = 14;                    // seven lie about, and as many again may be going or coming
const LAYERS = 16;
const PX = 76;                      // picture points to a letter height
const W = 496, H = 120;             // a word of nine letters goes in
const CELL = [W / PX, H / PX];      // how much of the writing one picture holds, in letter heights
const FAR_OFF = 0.2;
const UP_TIME = 0.55, DOWN_TIME = 0.28, JUMP_TIME = 0.16;
const SWEET = 1.75;                 // the emeem on top, against one that lies in the grass
const BACK = -0.19;                 // radians it leans away from you
const MERRY = 12, MERRY_TIME = 2.3; // sweets at the end of a round, and seconds of them

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t) => t * t * (3 - 2 * t);
/** Out of the ground, a little too far, and settling. */
const spring = (t) => { const u = t - 1; return 1 + u * u * (2.6 * u + 1.6); };

/**
 * A pebble that stands on its edge and looks along +Z, two across and two high. `aEnd`
 * says which end of it a point belongs to, for when it is pulled apart.
 */
function pebble() {
  // From the middle of the face outward, over the rim, and in again at the back.
  const ring = [[0, 0.03], [DISH - 0.035, 0.03], [DISH, 0.07], [0.895, 0.085], [0.955, 0.03], [0.992, -0.09], [1, -0.20], [0.965, -0.33], [0.83, -0.45], [0, -0.53]];
  const N = 26, pos = [], dish = [], end = [], idx = [], sign = (v) => (Math.abs(v) < 1e-6 ? 0 : Math.sign(v));
  ring.forEach(([r, z], k) => {
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const round = (v) => Math.sign(v) * Math.abs(v) ** (2 / ROUND);
      // Water never made anything quite even, but the enamel was poured in later.
      const rough = k > 2 ? 1 + 0.022 * Math.sin(a * 2 + 0.7) + 0.020 * Math.sin(a * 3 + 1.9) + 0.014 * Math.sin(a * 5 + 2.1) : 1;
      pos.push(round(c) * r * rough, round(s) * r * rough, z + (k > 4 ? 0.02 * Math.sin(a * 3 + k) : 0));
      dish.push(k < 3 ? r / DISH : 2 + k); end.push(sign(c), sign(s));
      // In the middle of the face and of the back the points are all in one place, until it is pulled apart.
      if (k && i) { const b = k * (N + 1) + i, t = b - N - 1; idx.push(t - 1, b - 1, t, t, b - 1, b); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDish', new THREE.Float32BufferAttribute(dish, 1));
  g.setAttribute('aEnd', new THREE.Float32BufferAttribute(end, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // The first and the last of a ring are the same place, and must look the same way.
  const n = g.attributes.normal;
  for (let k = 0; k < ring.length; k++) {
    const a = k * (N + 1), b = a + N, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  for (let i = 0; i <= N; i++) { n.setXYZ(i, 0, 0, 1); n.setXYZ((ring.length - 1) * (N + 1) + i, 0, 0, -1); }
  return g;
}

const PULL = 'transformed.xy += aEnd * aMore;';
/** What it is drawn with for its shadow, which is pulled apart as well. */
function shadeMaterial() {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aEnd; attribute vec2 aMore;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${PULL}`);
  };
  m.customProgramCacheKey = () => 'emeem-sign-shade';
  return m;
}

function stoneMaterial(assets, tSign) {
  const m = new THREE.MeshLambertMaterial({ map: assets.tex.cliff_d, normalMap: assets.tex.cliff_n });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, FIELD, { tSign: { value: tSign } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute float aDish; attribute vec4 aSign; attribute vec2 aHalf; attribute vec2 aEnd; attribute vec2 aMore;
        varying vec3 vPW; varying vec3 vPN; varying vec3 vL; varying vec3 vLN; varying vec3 vAx; varying vec3 vAy; varying vec4 vSign; varying float vUp;`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        ${PULL}
        mat3 turn = mat3( instanceMatrix );
        vec3 isc = vec3( length( turn[0] ), length( turn[1] ), length( turn[2] ) );
        vAx = turn[0] / isc.x; vAy = turn[1] / isc.y;
        vPW = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
        // In metres of the stone itself, whatever size it is being shown at, so
        // that neither the veins nor the writing slide about on it.
        vL = transformed * vec3( aHalf, aHalf.y );
        vLN = normalize( normal / vec3( aHalf, aHalf.y ) );
        vPN = normalize( vAx * vLN.x + vAy * vLN.y + cross( vAx, vAy ) * vLN.z );
        vSign = vec4( aSign.xy, aDish, aSign.w ); vUp = vPW.y - aSign.z;`);
    sh.fragmentShader = giveMatter(sh.fragmentShader)
      .replace('#include <common>', /* glsl */`#include <common>
        uniform highp sampler2DArray tSign;
        varying vec3 vPW; varying vec3 vPN; varying vec3 vL; varying vec3 vLN; varying vec3 vAx; varying vec3 vAy; varying vec4 vSign; varying float vUp;
        float enamel; float ink; float dIn;
        // vSign: which picture, metres to a letter height, how far out on the face, and how high a figure
        // is of a letter height, which is less than one in a fraction and makes its cut that much finer.
        float cutAt( vec2 p ) { return texture( tSign, vec3( p / ( vSign.y * vec2( ${CELL[0].toFixed(3)}, ${CELL[1].toFixed(3)} ) ) + 0.5, vSign.x ) ).r; }`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 tw = pow( abs( normalize( vLN ) ), vec3( 4.0 ) ); tw /= tw.x + tw.y + tw.z;
        vec3 tp = vL * 0.42 + vSign.x * 0.37;
        vec3 rock = texture2D( map, tp.zy ).rgb * tw.x + texture2D( map, tp.xz ).rgb * tw.y + texture2D( map, tp.xy ).rgb * tw.z;
        // Worn smooth and bleached: most of what colour it had has been rubbed off,
        // and there is a pale vein or two running through it.
        float grey = dot( rock, vec3( 0.3, 0.6, 0.1 ) );
        rock = mix( vec3( grey ), rock, 0.55 ) * ( 0.55 + 1.9 * grey ) + vec3( 0.020, 0.021, 0.023 );
        float vein = vL.y * 0.9 + vL.x * 0.5 + vL.z * 1.3 + vSign.x * 1.7 + grey * 1.1;
        rock = mix( rock, vec3( 0.52, 0.50, 0.46 ), 0.55 * smoothstep( 0.965, 0.995, sin( vein * 4.3 ) ) );
        enamel = vSign.z < 1.5 ? 1.0 - smoothstep( 0.985, 1.0, vSign.z ) : 0.0;
        dIn = vSign.z < 1.0 ? cutAt( vL.xy ) : ${FAR_OFF.toFixed(1)};
        float aa = max( fwidth( dIn ), 0.004 ) * 0.75;
        ink = ( 1.0 - smoothstep( - aa, aa, dIn ) ) * enamel;
        // A painted line round the edge, never thinner than a dot of the screen.
        float fw = max( fwidth( vSign.z ), 0.004 );
        float rim = ( 1.0 - smoothstep( 0.022, 0.022 + fw, abs( vSign.z - 0.935 ) ) ) * enamel;
        vec3 white = vec3( 0.86, 0.835, 0.765 );
        // Deeper in the glaze where it ran together, at the foot of the cut and along the edge.
        white *= mix( 1.0, 0.86, smoothstep( 0.86, 1.0, vSign.z ) );
        vec3 blue = vec3( 0.014, 0.030, 0.105 );
        // The upper edge of the cut keeps the light off what is right under it.
        blue *= mix( 1.0, 0.45, ink * smoothstep( - 0.05 * vSign.w, 0.01, cutAt( vL.xy + vec2( 0.0, 0.045 * vSign.y * vSign.w ) ) ) );
        diffuseColor.rgb = mix( rock, mix( white, blue, max( ink, rim * 0.92 ) ), enamel );
        // Where it stands in the ground, and under its own shoulder.
        diffuseColor.rgb *= mix( 0.38, 1.0, smoothstep( -0.05, 0.42, vUp ) );
        diffuseColor.rgb *= 1.0 - 0.45 * smoothstep( 0.90, 1.0, vSign.z ) * step( vSign.z, 1.001 ) * ( 1.0 - enamel );`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        gRough = 0.62; gOcc = 1.0;
        if ( MATTER_ON ) {
          vec3 ln = normalize( vLN );
          vec4 na = texture2D( normalMap, tp.zy ), nb = texture2D( normalMap, tp.xz ), nc = texture2D( normalMap, tp.xy );
          vec2 ro = na.ba * tw.x + nb.ba * tw.y + nc.ba * tw.z;
          vec3 bend = vec3( 0.0, na.y * 2.0 - 1.0, na.x * 2.0 - 1.0 ) * tw.x + vec3( nb.x * 2.0 - 1.0, 0.0, nb.y * 2.0 - 1.0 ) * tw.y + vec3( nc.xy * 2.0 - 1.0, 0.0 ) * tw.z;
          ln = normalize( ln + bend * 0.55 * ( 1.0 - enamel ) );
          gRough = mix( 0.34 + 0.42 * ro.x, 0.17, enamel );
          gOcc = mix( ro.y, 1.0, max( enamel, 0.4 ) );
          if ( enamel > 0.01 ) {
            // The wall of the cut: it falls away from the face, and the glaze is round along the top of it.
            float fine = 0.018 * vSign.y * vSign.w;
            vec2 g = vec2( cutAt( vL.xy + vec2( fine, 0.0 ) ), cutAt( vL.xy + vec2( 0.0, fine ) ) ) - dIn;
            ln.xy -= g * ( 34.0 / vSign.w ) * ( 1.0 - smoothstep( 0.0, 0.040 * vSign.w, abs( dIn + 0.006 * vSign.w ) ) ) * enamel;
            // Poured by hand, so what it mirrors is never quite straight.
            ln.xy += ( textureLod( tNoise, vL.xy * 0.11 + vSign.x * 0.3, 0.0 ).ba - 0.5 ) * 0.045 * enamel;
            gRough = mix( gRough, 0.28, ink );
            gOcc *= 1.0 - 0.45 * ink;
          }
          vec3 wn = normalize( vAx * ln.x + vAy * ln.y + cross( vAx, vAy ) * ln.z );
          normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz );
          ${grain('vPW', 'vPN', '2.1', '0.5')}
        }
        gOcc *= mix( 0.45, 1.0, smoothstep( -0.05, 0.5, vUp ) );`);
  };
  m.customProgramCacheKey = () => 'emeem-sign';
  return m;
}

/**
 * @param {object} ctx  the game's context; needs scene, assets, world, engine
 * @param {THREE.Group} sweets  the ordinary field of emeems, whose sweets these are
 */
export function createSigns(ctx, sweets) {
  const group = new THREE.Group();
  group.name = 'signs';
  group.visible = false;
  ctx.scene.add(group);

  /* ------------------------------------------------------ the little pictures */
  const pixels = new Uint16Array(W * H * LAYERS).fill(THREE.DataUtils.toHalfFloat(FAR_OFF));
  const tSign = new THREE.DataArrayTexture(pixels, W, H, LAYERS);
  tSign.format = THREE.RedFormat; tSign.type = THREE.HalfFloatType;
  tSign.minFilter = tSign.magFilter = THREE.LinearFilter; tSign.generateMipmaps = false;
  tSign.unpackAlignment = 2;
  tSign.needsUpdate = true;
  const drawn = Array.from({ length: LAYERS }, () => ({ text: '', used: 0 }));
  let clock = 0;
  const sketch = new Float32Array(W * H);
  /** The picture of a sign, drawn if need be. A few milliseconds, so one a frame and no more. */
  function picture(text, may) {
    let old = 0;
    for (let i = 0; i < LAYERS; i++) { if (drawn[i].text === text) { drawn[i].used = clock; return i; } if (drawn[i].used < drawn[old].used) old = i; }
    if (!may) return -1;
    const at = old * W * H, half = THREE.DataUtils.toHalfFloat, far = half(FAR_OFF), blank = Math.fround(FAR_OFF);
    cut(lay(text), W, H, PX, FAR_OFF, sketch);
    for (let i = 0; i < W * H; i++) pixels[at + i] = sketch[i] === blank ? far : half(sketch[i]);
    tSign.addLayerUpdate(old); tSign.needsUpdate = true;
    drawn[old].text = text; drawn[old].used = clock;
    return old;
  }

  /* -------------------------------------------------------------- the stones */
  const geo = pebble(), mat = stoneMaterial(ctx.assets, tSign);
  const stones = new THREE.InstancedMesh(geo, mat, MANY);
  stones.customDepthMaterial = shadeMaterial();
  const aSign = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const aHalf = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 2).fill(1), 2).setUsage(THREE.DynamicDrawUsage);
  const aMore = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aSign', aSign); geo.setAttribute('aHalf', aHalf); geo.setAttribute('aMore', aMore);
  stones.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  stones.castShadow = stones.receiveShadow = true;
  stones.frustumCulled = false;      // one draw for all of them, and they are always in front of you
  group.add(stones);
  // For the upscaler, which follows what moves: see motion.js.
  // Each stand-in has a shape of its own, pulled apart as its stone is: where the two are not the same, the
  // long ends of a stone are a blur as soon as you run.
  const copies = Array.from({ length: MANY }, () => {
    const o = new THREE.Object3D(); o.visible = false; o.matrixAutoUpdate = false;
    o.geometry = new THREE.BufferGeometry().setIndex(geo.index).setAttribute('position', geo.attributes.position.clone().setUsage(THREE.DynamicDrawUsage)); o.geometry.boundingSphere = new THREE.Sphere();
    return o;
  });
  stones.userData.followed = copies;
  function pull(shape, more) {
    const to = shape.attributes.position, from = geo.attributes.position, end = geo.attributes.aEnd;
    for (let i = 0; i < to.count; i++) to.setXY(i, from.getX(i) + end.getX(i) * more[0], from.getY(i) + end.getY(i) * more[1]);
    to.needsUpdate = true; shape.boundingSphere.radius = 1.2 + more[0] + more[1];
  }

  // Where it meets the grass, past the reach of the shadow map.
  const flat = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const foot = new THREE.InstancedMesh(flat, ctx.world.props.materials.contact, MANY);
  foot.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  foot.frustumCulled = false; foot.renderOrder = 1;
  group.add(foot);

  /* -------------------------------------------------------------- the sweets */
  // The very ones of the ordinary field, same sugar and same colours, but all in
  // one draw. They sit on a stone that throws a shadow, so they need none.
  const tones = []; let drop = null, sugar = null;
  for (const o of sweets.children) {
    if (!o.isMesh || !o.material || !o.material.customProgramCacheKey || !/^glaze-emeem/.test(o.material.customProgramCacheKey())) continue;
    drop = drop || o.geometry; sugar = sugar || o.material;
    if (!tones.some((c) => c.equals(o.material.color))) tones.push(o.material.color.clone());
  }
  const glaze = patchOf(sugar), boiled = sugar.clone();
  boiled.color.set(0xffffff); boiled.emissive.set(0xffffff);
  boiled.onBeforeCompile = (sh, r) => {
    glaze.call(sugar, sh, r);
    sh.vertexShader = sh.vertexShader.replace('inverse( modelMatrix )', 'inverse( modelMatrix * instanceMatrix )');
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb;');
  };
  boiled.customProgramCacheKey = () => 'glaze-emeem-many';
  const tray = new THREE.InstancedMesh(drop, boiled, MANY);
  tray.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < MANY; i++) tray.setColorAt(i, tones[i % tones.length]);
  tray.instanceColor.setUsage(THREE.DynamicDrawUsage);
  tray.receiveShadow = true; tray.frustumCulled = false;
  const balls = Array.from({ length: MANY }, () => { const o = new THREE.Object3D(); o.visible = false; o.matrixAutoUpdate = false; return o; });
  tray.userData.followed = balls;
  group.add(tray);

  const all = Array.from({ length: MANY }, (_, i) => ({
    key: 0, text: '', x: 0, z: 0, y: 0, mode: 'off', t: 0, wait: 0, layer: -1, em: 1, tall: 1, k: 1, half: [1, 1], unit: [1, 1], more: [0, 0], lean: BACK, yaw: 0, size: 1, up: 0, nudge: 0, spin: i * 2.1, tone: i % tones.length,
    sweet: 'off', st: 0, hold: 0, at: new THREE.Vector3(), from: new THREE.Vector3(), vel: new THREE.Vector3(), top: new THREE.Vector3(), copy: copies[i], ball: balls[i],
  }));
  let keys = 0, next = 0;

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3();

  /**
   * Puts a stone down. It comes out of the ground.
   * @param {string} text  what is on it
   * @param {{x:number,y:number,z:number}} [hop]  where its emeem jumps over from, if it does
   * @param {object} [dress]  what all the signs of this question stand on: see learn/stones.js
   * @returns {number} what to call it by
   */
  function put(text, x, z, wait = 0, hop = null, dress = null) {
    const o = all.find((a) => a.mode === 'off' && a.sweet === 'off') || all.find((a) => a.mode === 'down') || all[0];
    const g = lay(text), s = stoneOf(text, dress || dressOf([text]));
    o.key = ++keys; o.text = text; o.x = x; o.z = z; o.mode = 'up'; o.dusty = false; o.t = 0; o.wait = wait; o.layer = -1;
    o.half = s.half; o.unit = s.unit; o.more = s.more; pull(o.copy.geometry, s.more); o.em = s.em; o.k = g.k; o.tall = o.em * (g.hi - g.lo); o.nudge = 0; o.up = 0; o.size = 0;
    // A tall one leans less, or its head would be a long way behind its foot.
    o.lean = BACK * Math.min(1, 1.2 / s.half[1]);
    o.yaw = Math.atan2(ctx.camera.position.x - x, ctx.camera.position.z - z);
    o.y = footOf(ctx.world.sampleGroundY, x, z, s.half[0], o.yaw);
    if (hop) { o.from.set(hop.x, hop.y, hop.z); if (hop.tone !== undefined) o.tone = hop.tone; } else o.tone = next++ % tones.length;
    o.sweet = hop ? 'over' : 'wait'; o.st = 0;
    return o.key;
  }
  /**
   * A round is done: a dozen sweets jump out of the ground in front of the hand, all
   * at once, and hop away over the grass. They are worth nothing. They are glad.
   */
  function shower(at, run) {
    let n = 0;
    for (const o of all) {
      if (n >= MERRY) break;
      if (o.mode !== 'off' || o.sweet !== 'off') continue;
      const a = n * 2.4, r = 1.3 + (n % 4) * 0.45, c = Math.cos(a), s = Math.sin(a);
      // Ahead of somebody who is running, and it runs along with him.
      o.at.set(at.x + run.x * 0.5 + c * r * 1.5, 0, at.z + run.z * 0.5 - 4.2 + s * r);
      o.y = ctx.world.sampleGroundY(o.at.x, o.at.z); o.at.y = o.y - 0.3;
      o.vel.set(run.x * 0.7 + c * 1.5, 6.4 + ((n * 7) % 5) * 0.55, run.z * 0.7 + s * 0.9);
      o.sweet = 'merry'; o.st = -0.045 * n; o.tone = n % tones.length; o.key = 0; o.text = ''; o.dusty = false;
      n++;
    }
  }
  const find = (key) => all.find((a) => a.key === key && a.mode !== 'off');
  /** The emeem jumps into the hand and the stone goes under. One that is not wanted is held for a moment, until it jumps out again. */
  function give(key, hold = 0) { const o = find(key); if (!o) return; o.hold = hold; o.mode = 'down'; o.dusty = false; o.t = 0; o.sweet = 'hand'; o.st = 0; o.from.copy(o.at); }
  /** The stone and its emeem go under, with nobody having touched them. */
  function sink(key) { const o = find(key); if (!o || o.mode === 'down') return; o.mode = 'down'; o.dusty = false; o.t = 0; }
  function clear(now) { for (const o of all) { if (now) { o.mode = o.sweet = 'off'; o.key = 0; o.ball.visible = o.copy.visible = false; } else if (o.mode !== 'off') sink(o.key); } }

  function update(dt, hand) {
    clock += dt;
    const cam = ctx.camera.position;
    let n = 0, sweet = 0, spare = true;
    for (const o of all) {
      o.copy.visible = o.ball.visible = false;
      if (o.mode === 'off' && o.sweet === 'off') continue;
      if (o.sweet === 'merry') {
        o.st += dt;
        if (o.st < 0) continue;
        if (o.st > MERRY_TIME) { o.sweet = 'off'; continue; }
        if (!o.dusty) { o.dusty = true; ctx.world.stir(o.at.x, o.at.z + 0.1, 0.7, 1); }
        o.vel.y -= 15 * dt; o.at.addScaledVector(o.vel, dt); o.spin += dt * 5;
        // Every hop is half as high as the last.
        if (o.vel.y < 0 && o.at.y < o.y + 0.2) { o.y = ctx.world.sampleGroundY(o.at.x, o.at.z); o.at.y = Math.max(o.at.y, o.y + 0.2); o.vel.y *= -0.62; }
        _m.compose(o.at, _q.setFromEuler(_e.set(0.25 + o.st * 3, o.spin, 0)), _s.setScalar(1.25 * clamp01(o.st * 9) * clamp01((MERRY_TIME - o.st) * 4) + 1e-4));
        tray.setMatrixAt(sweet, _m); tray.setColorAt(sweet, tones[o.tone]);
        o.ball.matrixWorld.copy(_m); o.ball.visible = true;
        sweet++;
        continue;
      }
      if (o.wait > 0) { o.wait -= dt; continue; }
      if (o.mode !== 'off') {
        if (o.layer < 0 || drawn[o.layer].text !== o.text) { o.layer = picture(o.text, spare); if (o.layer < 0) continue; spare = false; }
        drawn[o.layer].used = clock;
        o.t += dt;
        // Out of the ground or into it, and a little of the ground comes along.
        if (!o.dusty && o.mode !== 'there') { o.dusty = true; ctx.world.stir(o.x - o.half[0] * 0.55, o.z + 0.25, 0.9, 1.3); ctx.world.stir(o.x + o.half[0] * 0.55, o.z + 0.25, 0.9, 1.3); }
        if (o.mode === 'up') { o.up = spring(clamp01(o.t / UP_TIME)); if (o.t >= UP_TIME) { o.mode = 'there'; o.up = 1; } }
        if (o.mode === 'down') { o.up = 1 - ease(clamp01(o.t / DOWN_TIME)); if (o.t >= DOWN_TIME) { o.mode = 'off'; if (o.sweet === 'sit' || o.sweet === 'wait') o.sweet = 'off'; } }
      }
      const dx = cam.x - o.x, dz = cam.z - o.z, far = Math.hypot(dx, dz);
      const size = 0.70 + 0.30 * clamp01((far - 7.6) / 7.4) + 0.14 * clamp01((far - 15) / 8);
      o.size = size;
      const h = o.half[1] * size, u = o.unit[1] * size;
      if (o.mode !== 'off') {
        const turn = Math.atan2(dx, dz) - o.yaw;
        o.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-5 * dt));
        // The one that would do rocks a little, once there has been some trouble.
        const rock = o.nudge ? Math.sin(clock * 5.2) * 0.075 * Math.max(0, Math.sin(clock * 1.3)) : 0;
        _q.setFromEuler(_e.set(o.lean, o.yaw, rock / Math.max(1, o.half[0] / 1.6)));
        const deep = (1 - o.up) * h * 2.12;
        _p.set(o.x, o.y + h - u * 0.08 - deep, o.z); _s.set(o.unit[0] * size, u, u);
        _m.compose(_p, _q, _s);
        stones.setMatrixAt(n, _m);
        aSign.setXYZW(n, o.layer, o.em, o.y, o.k); aHalf.setXY(n, o.unit[0], o.unit[1]); aMore.setXY(n, o.more[0], o.more[1]);
        o.copy.matrixWorld.copy(_m); o.copy.visible = true;
        const k = clamp01(o.up * 1.3);
        // Seen from so low down, only what comes out towards you of this shade is ever seen.
        _m.makeScale((o.half[0] + 0.42 * o.unit[0]) * size * k + 1e-4, 1, u * 1.3 * k + 1e-4).setPosition(o.x, o.y + 0.03, o.z + 0.06 * size);
        foot.setMatrixAt(n, _m);
        n++;
        // The top of the stone, where the sweet sits.
        o.top.set(0, 1, 0).applyQuaternion(_q).multiplyScalar(h * 0.985).add(_p); o.top.y += 0.13 * SWEET * size;
      }
      const s = o.at;
      o.st += dt; o.spin += dt * 1.6;
      let k = SWEET * size;
      if (o.sweet === 'wait') { o.sweet = 'sit'; o.st = 0; }
      if (o.sweet === 'sit') s.copy(o.top).setY(o.top.y + 0.05 * Math.sin(clock * 2.6 + o.spin * 0.1));
      else if (o.sweet === 'hand') {
        const t = clamp01(o.st / JUMP_TIME);
        s.lerpVectors(o.from, hand, t); s.y += Math.sin(t * Math.PI) * 0.35;
        k = SWEET * size * (1 - t) + 0.9 * t;
        if (t >= 1 && o.st >= o.hold) o.sweet = 'off';
      } else if (o.sweet === 'over') {
        // Out of the hand again in two hops over the grass, and up on to its stone.
        const t = clamp01(o.st / 0.85), two = t < 0.55 ? t / 0.55 : (t - 0.55) / 0.45;
        const mx = o.from.x + (o.x - o.from.x) * 0.6, mz = o.from.z + (o.z - o.from.z) * 0.6, my = o.y + 0.25;
        if (t < 0.55) s.set(o.from.x + (mx - o.from.x) * two, o.from.y + (my - o.from.y) * two + Math.sin(two * Math.PI) * 1.3, o.from.z + (mz - o.from.z) * two);
        else s.set(mx + (o.top.x - mx) * two, my + (o.top.y - my) * two + Math.sin(two * Math.PI) * 1.5, mz + (o.top.z - mz) * two);
        k = 0.9 + (SWEET * size - 0.9) * t;
        if (t >= 1) { o.sweet = 'sit'; o.st = 0; }
      }
      if (o.sweet === 'off') continue;
      _m.compose(s, _q.setFromEuler(_e.set(0.25, o.spin, 0)), _s.setScalar(k));
      tray.setMatrixAt(sweet, _m); tray.setColorAt(sweet, tones[o.tone]);
      o.ball.matrixWorld.copy(_m); o.ball.visible = true;
      sweet++;
    }
    stones.count = foot.count = n;
    stones.visible = foot.visible = n > 0;
    tray.count = sweet; tray.visible = sweet > 0;
    tray.instanceMatrix.needsUpdate = tray.instanceColor.needsUpdate = true;
    stones.instanceMatrix.needsUpdate = foot.instanceMatrix.needsUpdate = aSign.needsUpdate = aHalf.needsUpdate = aMore.needsUpdate = true;
  }

  return {
    group, all, put, give, sink, clear, update, find, shower,
    nudge(key, on) { const o = find(key); if (o) o.nudge = on ? 1 : 0; },
    /** For main.js to build the shaders from, behind the loading card. */
    swatch(at = null) { _m.makeScale(0.1, 0.1, 0.1); if (at) _m.setPosition(at.x, at.y - 4, at.z); for (const o of [stones, foot, tray]) { o.count = 1; o.visible = true; o.setMatrixAt(0, _m); o.instanceMatrix.needsUpdate = true; } },
    triangles: geo.index.count / 3, tones: tones.length,
  };
}
