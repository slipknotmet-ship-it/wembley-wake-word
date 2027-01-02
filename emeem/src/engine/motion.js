import * as THREE from 'three';

/**
 * engine/motion.js - where everything that moves by itself was a frame ago.
 *
 * The upscaler can work out for itself where a rock was last frame: the rock
 * stood still and the camera moved. A hand galloping on five fingers it cannot.
 * So the few things that do move are drawn once more, small, with no light and no
 * colour: every point of them writes down how far it has come across the picture
 * since the last frame. That takes last frame's place for each thing and, for the
 * ones with bones, last frame's bones, which are kept here for the purpose.
 *
 * Only points that can be SEEN may write, and the depth of the finished picture
 * says which those are. So nothing here needs sorting, and a thing that opens up
 * to show the hand behind it (see.js) is not believed where it is open.
 */

/** Of a swarm, how many are followed, and how near one must be. Metres. */
const SWARM = 8;
const SWARM_NEAR = 18;
/** Farther than this in one frame is not movement, it is a teleport. Metres. */
const LEAP = 3;

const VERT = /* glsl */`
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform mat4 uNow; uniform mat4 uThen; uniform vec2 uShift; uniform highp vec4 uProj; uniform float uRound;
varying vec3 vNow; varying vec3 vThen;
#ifdef USE_SKINNING
uniform highp sampler2D tThen;
mat4 boneThen( const in float i ) {
	int size = textureSize( tThen, 0 ).x;
	int j = int( i ) * 4;
	int x = j % size;
	int y = j / size;
	return mat4( texelFetch( tThen, ivec2( x, y ), 0 ), texelFetch( tThen, ivec2( x + 1, y ), 0 ), texelFetch( tThen, ivec2( x + 2, y ), 0 ), texelFetch( tThen, ivec2( x + 3, y ), 0 ) );
}
#endif
// An orb is drawn round wherever it is in the picture (entities/emeem.js), so its double is too.
vec4 roundO( vec4 p, vec4 mid ) {
	if ( uRound < 0.5 || mid.w < 0.3 || p.w < 0.1 ) return p;
	vec2 at = mid.xy / mid.w * uProj.xy, off = p.xy / p.w * uProj.xy - at;
	float aside = length( at );
	if ( aside < 0.001 ) return p;
	vec2 dir = at / aside;
	off -= dir * dot( off, dir ) * ( 1.0 - inversesqrt( 1.0 + aside * aside ) );
	return vec4( ( at + off ) / uProj.xy * p.w, p.zw );
}
void main() {
	#include <begin_vertex>
	#include <morphtarget_vertex>
	vec4 now = vec4( transformed, 1.0 ), then = now;
	#ifdef USE_SKINNING
	vec4 b = bindMatrix * now;
	now = ( getBoneMatrix( skinIndex.x ) * b ) * skinWeight.x + ( getBoneMatrix( skinIndex.y ) * b ) * skinWeight.y + ( getBoneMatrix( skinIndex.z ) * b ) * skinWeight.z + ( getBoneMatrix( skinIndex.w ) * b ) * skinWeight.w;
	then = ( boneThen( skinIndex.x ) * b ) * skinWeight.x + ( boneThen( skinIndex.y ) * b ) * skinWeight.y + ( boneThen( skinIndex.z ) * b ) * skinWeight.z + ( boneThen( skinIndex.w ) * b ) * skinWeight.w;
	#endif
	vec4 p = uNow * vec4( now.xyz, 1.0 ), q = uThen * vec4( then.xyz, 1.0 );
	p = roundO( p, uNow[ 3 ] ); q = roundO( q, uThen[ 3 ] );
	vNow = p.xyw;
	vThen = q.xyw;
	// Nudged exactly as the picture was, or the two would not lie on each other.
	p.xy += uShift * p.w;
	gl_Position = p;
}`;

const FRAG = /* glsl */`
uniform highp sampler2D tDepth; uniform vec4 uProj; uniform float uKnown;
varying vec3 vNow; varying vec3 vThen;
void main() {
	float z = uProj.z * uProj.w / ( uProj.w - texelFetch( tDepth, ivec2( gl_FragCoord.xy ), 0 ).r * ( uProj.w - uProj.z ) );
	if ( abs( z - vNow.z ) > 0.006 + z * 0.0015 ) discard;
	// How far across the picture, how deep it was then, and that somebody was here.
	gl_FragColor = vec4( ( vThen.xy / max( vThen.z, 1e-4 ) - vNow.xy / vNow.z ) * 0.5, uKnown > 0.5 ? vThen.z : - 1.0, 1.0 );
}`;

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.PerspectiveCamera} camera
 * @param {object} common  the shared uniforms of post.js: depth, and how to read it
 */
export function createMotion(renderer, camera, common) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const scene = new THREE.Scene();
  // Every double below borrows the place of the thing it doubles, which has just been drawn.
  scene.matrixWorldAutoUpdate = false;
  const shift = { value: new THREE.Vector2() };
  const nowVP = new THREE.Matrix4();
  const _clear = new THREE.Color();
  let frame = 1;

  function material() {
    return new THREE.ShaderMaterial({
      name: 'motion', vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.NoBlending,
      uniforms: { uNow: { value: new THREE.Matrix4() }, uThen: { value: new THREE.Matrix4() }, uShift: shift, uRound: { value: 0 }, uKnown: { value: 0 }, tThen: { value: null }, tDepth: common.tDepth, uProj: common.uProj },
    });
  }

  /* ---------------------------------------------------------------- bodies */
  const bodies = [];
  /**
   * @param {() => (THREE.Object3D|null)} get  a thing that moves. Every solid mesh in it is
   *   followed, point by point, from the first frame it is there. An instanced mesh may
   *   name stand-ins for some of its copies in `userData.followed`: bare Object3Ds whose
   *   `matrixWorld` and `visible` it keeps, with a `geometry` of its own if it is not shaped like the rest.
   * @returns {() => void} call it to stop
   */
  function add(get) {
    const b = { get, root: null, parts: [] };
    bodies.push(b);
    return () => { const i = bodies.indexOf(b); if (i >= 0) bodies.splice(i, 1); drop(b); };
  }
  function drop(b) {
    for (const p of b.parts) { scene.remove(p.twin); p.twin.material.dispose(); if (p.bones) p.bones.dispose(); }
    b.parts.length = 0;
    b.root = null;
  }
  /** Makes a double of every mesh in it. Once, and behind the loading card: see warm(). */
  function meet(b, root) {
    drop(b);
    b.root = root;
    root.traverse((o) => {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!o.isMesh || !m || !m.depthWrite) return;
      // Many copies in one draw: only the copies somebody stands in for are followed.
      if (o.isInstancedMesh) { for (const g of o.userData.followed || []) double(b, g, g.geometry || o.geometry); return; }
      double(b, o, o.geometry);
    });
  }
  function double(b, o, geometry) {
    const twin = o.isSkinnedMesh ? new THREE.SkinnedMesh(geometry, material()) : new THREE.Mesh(geometry, material());
    twin.matrixAutoUpdate = false;
    twin.matrixWorld = o.matrixWorld;
    twin.frustumCulled = o.frustumCulled;
    if (o.morphTargetInfluences) twin.morphTargetInfluences = o.morphTargetInfluences;
    const part = { o, twin, was: new THREE.Matrix4(), at: new THREE.Vector3(), bones: null, kept: -9, drawn: 0 };
    if (o.isSkinnedMesh) {
      twin.skeleton = o.skeleton;
      twin.bindMatrix = o.bindMatrix;
      twin.bindMatrixInverse = o.bindMatrixInverse;
      twin.bindMode = o.bindMode;
    }
    twin.onBeforeRender = () => { part.drawn = frame; };   // only if it is in the picture at all
    twin.visible = false;
    b.parts.push(part);
    scene.add(twin);
  }

  /** Is it there to be seen, and everything it hangs from? */
  function shown(o) {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  /** Last frame's bones, in a picture of the same shape as three keeps this frame's in. */
  function keepBones(p) {
    const s = p.o.skeleton;
    const now = s.boneTexture;
    if (!now) return false;
    if (!p.bones || p.bones.image.width !== now.image.width) {
      if (p.bones) p.bones.dispose();
      p.bones = new THREE.DataTexture(new Float32Array(now.image.data.length), now.image.width, now.image.height, THREE.RGBAFormat, THREE.FloatType);
      p.twin.material.uniforms.tThen.value = p.bones;
    }
    p.bones.image.data.set(now.image.data);
    p.bones.needsUpdate = true;
    return true;
  }

  function aim(u, o, was, known, wasVP) {
    u.uNow.value.multiplyMatrices(nowVP, o.matrixWorld);
    if (o.isSkinnedMesh) u.uNow.value.multiply(o.bindMatrixInverse);
    u.uThen.value.multiplyMatrices(wasVP, was);
    u.uKnown.value = known ? 1 : 0;
    u.uRound.value = o.userData.round ? 1 : 0;
  }
  const leapt = (o, at) => { const e = o.matrixWorld.elements; return Math.abs(e[12] - at.x) + Math.abs(e[13] - at.y) + Math.abs(e[14] - at.z) > LEAP; };

  /* ---------------------------------------------------------------- swarms */
  /* Sweets: small things in great number that bob and spin on the spot. Only the
   * nearest are followed. Each gets a card with its last place the first time it
   * comes near, and keeps the card, so nothing is made while you play after that. */
  const swarms = [];
  const cards = new WeakMap();
  const near = [];
  for (let i = 0; i < SWARM; i++) {
    const twin = new THREE.Mesh(new THREE.BufferGeometry(), material());
    twin.matrixAutoUpdate = false;
    twin.visible = false;
    scene.add(twin);
    near.push({ o: null, far: 0, twin });
  }
  /** @param {() => (THREE.Object3D|null)} get  its meshes, direct children only, are followed */
  function addSwarm(get) { swarms.push(get); }

  function followSwarms(wasVP) {
    let found = 0;
    const at = camera.matrixWorld.elements;
    for (let s = 0; s < swarms.length; s++) {
      const g = swarms[s]();
      if (!g || !g.visible) continue;
      for (let c = 0; c < g.children.length; c++) {
        const o = g.children[c];
        if (!o.visible || !o.isMesh) continue;
        const e = o.matrixWorld.elements;
        const x = e[12] - at[12];
        const z = e[14] - at[14];
        const far = x * x + z * z;
        // At your back, or too far off for it to matter.
        if (far > SWARM_NEAR * SWARM_NEAR || x * at[8] + z * at[10] > 0.5) continue;
        let i = found < SWARM ? found++ : (far < near[SWARM - 1].far ? SWARM - 1 : -1);
        if (i < 0) continue;
        const slot = near[i];                     // the nearest few, kept in order as they are met
        for (; i > 0 && near[i - 1].far > far; i--) near[i] = near[i - 1];
        near[i] = slot;
        slot.o = o;
        slot.far = far;
      }
    }
    for (let i = 0; i < SWARM; i++) {
      const { o, twin } = near[i];
      twin.visible = i < found;
      if (i >= found) { near[i].o = null; continue; }
      let c = cards.get(o);
      if (!c) { c = { was: new THREE.Matrix4(), at: new THREE.Vector3(), frame: -9 }; cards.set(o, c); }
      twin.geometry = o.geometry;
      twin.matrixWorld = o.matrixWorld;
      aim(twin.material.uniforms, o, c.was, c.frame === frame - 1 && !leapt(o, c.at), wasVP);
      c.was.copy(o.matrixWorld);
      c.at.setFromMatrixPosition(o.matrixWorld);
      c.frame = frame;
      near[i].o = null;
    }
  }

  /* ------------------------------------------------------------------ sway */
  /* Crowns in the wind are bent by their own shader, and falling leaves are thrown about by
   * theirs, so only they know where they were. They bring their own doubles, and are told when
   * those have been drawn. */
  const sways = [];
  /** @param {() => (THREE.Object3D|null)} get  whose `userData.sway` is { make(common) -> [{of, twin}], drawn() } */
  function addSway(get) { sways.push({ get, by: null, list: null }); }
  const own = { uNow: { value: nowVP }, uThen: { value: new THREE.Matrix4() }, uShift: shift, uKnown: { value: 0 }, tDepth: common.tDepth, uProj: common.uProj, fragment: FRAG };
  function followSway(wasVP) {
    own.uThen.value.copy(wasVP);
    for (let i = 0; i < sways.length; i++) {
      const s = sways[i];
      const o = s.list ? null : s.get();
      if (o && o.userData.sway) { s.by = o.userData.sway; s.list = s.by.make(own); for (const { twin } of s.list) { twin.frustumCulled = false; twin.matrixAutoUpdate = false; scene.add(twin); } }
      if (s.list) for (let j = 0; j < s.list.length; j++) s.list[j].twin.visible = shown(s.list[j].of);
    }
  }

  /* ----------------------------------------------------------------- frame */
  /**
   * Call it once the scene has been drawn and its camera given back.
   * @param {THREE.Matrix4} wasVP   last frame's camera, without its nudge
   * @param {THREE.Vector4} jitter  this frame's nudge, in small pixels
   */
  function draw(wasVP, jitter) {
    nowVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    shift.value.set((2 * jitter.x) / target.width, (2 * jitter.y) / target.height);
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const root = b.get();
      if (root && root !== b.root) meet(b, root);
      for (let j = 0; j < b.parts.length; j++) {
        const p = b.parts[j];
        p.twin.visible = !!root && shown(p.o) && (!p.o.isSkinnedMesh || !!p.o.skeleton.boneTexture);
        if (!p.twin.visible) continue;
        if (p.o.isSkinnedMesh) p.twin.boundingSphere = p.o.boundingSphere;
        const known = p.kept === frame - 1 && !leapt(p.o, p.at);
        // `was` already has the way into its bones in it, for those that have any.
        aim(p.twin.material.uniforms, p.o, p.was, known, wasVP);
      }
    }
    followSwarms(wasVP);
    followSway(wasVP);
    const a = renderer.getClearAlpha();
    renderer.getClearColor(_clear);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setClearColor(_clear, a);
    for (let i = 0; i < bodies.length; i++) for (let j = 0; j < bodies[i].parts.length; j++) {
      const p = bodies[i].parts[j];
      if (p.drawn !== frame) continue;
      if (p.o.isSkinnedMesh && !keepBones(p)) continue;
      p.was.copy(p.o.matrixWorld);
      p.at.setFromMatrixPosition(p.o.matrixWorld);
      if (p.o.isSkinnedMesh) p.was.multiply(p.o.bindMatrixInverse);
      p.kept = frame;
    }
    for (let i = 0; i < sways.length; i++) if (sways[i].by) { sways[i].by.drawn(); own.uKnown.value = 1; }
    frame++;
  }

  return {
    add, addSwarm, addSway, draw, target,
    /** Everything there is so far, so that its shaders can be built ahead of time. */
    ready() { for (const b of bodies) { const r = b.get(); if (r && r !== b.root) meet(b, r); } followSway(own.uThen.value); return scene; },
    dispose() {
      target.dispose();
      for (const b of bodies) drop(b);
      for (const n of near) n.twin.material.dispose();
      for (const s of sways) for (const { twin } of s.list || []) twin.material.dispose();
    },
    get count() { let n = 0; for (const o of scene.children) if (o.visible) n++; return n; },
  };
}
