import * as THREE from 'three';
import { BUILD, MATTER, noiseAt } from './matter.js';
import { lakeCentreZ } from '../world/biome.js';
import { FACE } from '../world/puddleFace.js';

/**
 * engine/mirror.js
 *
 * A REAL MIRROR, lying in the plane of the ground.
 *
 * The lake and the puddles are flat and at one height, so one picture serves
 * them all: the world drawn again from under the surface, at half size. Trees,
 * the canoe, the Protector and the hand stand on their heads in it, where the
 * sky photograph alone could only ever show sky.
 *
 * It is a second drawing of the world, so it is kept lean. It never runs unless
 * something on screen can show it, never below tier 2, never in a cutscene; it
 * leaves out everything that lies flat or is too small to be missed, draws the
 * far version of every shape, and borrows the shadows the last frame made.
 *
 * Where nothing is drawn the picture is EMPTY, not sky: its alpha says so, and
 * the water looks the photograph up there itself, sharper than this could.
 */

/** Never mirrored: the mirror itself, what lies on it, and small stuff. */
const LEAVE = /^(sky|ground|water.*|wake.*|weather|motes|puffs|grass|contact.*|pool.*|dune.*|fern.*|weed.*|flower.*|branch.*|trash.*|carton.*|roots.*)$/;

/**
 * All that the FIRST lake may show. Its far side is the lip of the falls, and
 * what lies past that is a secret until you have gone over: the cloud that hides
 * it reaches down to the water, but seen from under the water it does not.
 * `world` is a box of other things, so it is opened and the same is asked again.
 */
const FIRST = /^(player|monster|boats|falls.*)$/;
/** Seconds it goes on after the last puddle was seen, and how fast it comes and goes. */
const LINGER = 0.7;
const FADE = 2.6;

/**
 * Where the puddles are. One read of the noise: broad shapes with ragged edges.
 * `open` is the share of the ground they take: see PUDDLES.
 * Returns how deep it is, 0 dry to 1, and the damp rim round it.
 */
export const PUDDLE = { size: 33, broad: 0.76 };
export const PUDDLE_PARS = /* glsl */`
float gStand = 0.0;         // how far the water stands over the ground, in the same measure as open
vec2 puddleAt( vec2 p, float open ) {
	vec2 n = textureLod( tNoise, p * ${(1 / PUDDLE.size).toFixed(6)}, 0.0 ).ba;
	float h = n.x * ${PUDDLE.broad.toFixed(2)} + n.y * ${(1 - PUDDLE.broad).toFixed(2)} - ( 1.0 - open );
	gStand = h;
	return vec2( smoothstep( 0.0, 0.012, h ), smoothstep( - 0.055, 0.004, h ) );
}
`;
/** The same for the CPU: how far the water stands over the ground, less than nothing where there is none. */
export const puddleStands = (x, z, open) => noiseAt(x / PUDDLE.size, z / PUDDLE.size, 2) * PUDDLE.broad + noiseAt(x / PUDDLE.size, z / PUDDLE.size, 3) * (1 - PUDDLE.broad) - (1 - open);
/** True where the ground holds water. */
export const puddleHere = (x, z, open) => puddleStands(x, z, open) > 0;
/** Share of the ground under water: a city street dry and wet, and open country in the rain. */
export const PUDDLES = { dry: 0.20, wet: 0.40, wild: 0.16 };

export function createMirror(renderer, scene, camera) {
  const cam = new THREE.PerspectiveCamera();
  let target = null;
  const gpu = { calls: 0, triangles: 0 };
  const out = { on: false, gpu, get target() { return target; }, render };

  const _plane = new THREE.Plane();
  const _clip = new THREE.Vector4();
  const _q = new THREE.Vector4();
  const _up = new THREE.Vector3(0, 1, 0);
  const _pt = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _at = new THREE.Vector3();
  const _keep = new THREE.Color();
  const hidden = [];
  const thin = [];
  const secret = [];
  const list = [];
  let age = 0;
  let water = null;
  let ice = null;                    // a lake frozen over: world/ice.js
  let kinds = null;                  // the props the pairs in `thin` were made from
  let strength = 0;                  // 0 not there, 1 all of it
  let until = -1;
  let clock = 0;
  let dead = false;                  // this chip cannot do it: plain sky from here on
  const _last = new THREE.Vector3(0, 1e6, 0);
  /** How high the mirror lies: in the ground for a puddle, at the middle of the waves for a lake. */
  let level0 = 0;
  const LAKE_Y = 0.22;

  /** What to leave out, looked up now and then: cars and walkers come and go. */
  function scan() {
    list.length = 0;
    water = ice = null;
    scene.traverse((o) => {
      if (o.name === 'water') water = o; else if (o.name === 'ice') ice = o;
      if (o.name && LEAVE.test(o.name)) list.push(o);
      else if (o.userData && o.userData.noMirror) list.push(o);
    });
    secret.length = 0;
    for (const o of scene.children) {
      if (o.name === 'world') { for (const c of o.children) if (!FIRST.test(c.name)) secret.push(c); } else if (!o.isLight && !o.isCamera && !FIRST.test(o.name)) secret.push(o);
    }
    // Near and far versions of one shape share a kind: "log1 near", "log1 far".
    // Those are made once, when the world is.
    const props = scene.getObjectByName('props');
    if (props && props !== kinds) {
      kinds = props;
      thin.length = 0;
      const byName = new Map(props.children.map((m) => [m.name, m]));
      for (const m of props.children) {
        const far = m.name.endsWith(' near') && byName.get(m.name.replace(' near', ' far'));
        if (far && far.geometry !== m.geometry) thin.push({ m, near: m.geometry, far: far.geometry });
      }
    }
  }

  /** Is any of the lake, or any puddle, in the picture? */
  function reflecting(look) {
    level0 = 0;
    const sea = !!(water && water.visible);
    const at = sea ? water.position : ice && ice.parent.visible ? ice.parent.position : null;
    if (at && camera.position.z > at.z - 60 && camera.position.z - at.z < 95) {
      camera.getWorldDirection(_dir);
      if (_dir.z < 0.2 || camera.position.z < at.z + 40) { if (sea) level0 = LAKE_Y; return true; }
    }
    if (!look || look.gorge) return false;
    if (look.skyA !== 'city' && look.skyB !== 'city' && look.biome !== 3) return false;
    // Studio's town has had a shower: there is a shine on all of the street.
    if (BUILD.studio && look.wet > 0.1) return true;
    const open = PUDDLES.dry + (PUDDLES.wet - PUDDLES.dry) * look.wet;
    // A fan of points over the street in front of the lens.
    camera.getWorldDirection(_dir);
    const a = Math.atan2(_dir.x, -_dir.z);
    for (let i = 0; i < 48; i++) {
      const d = 3 + (i >> 3) * 4.5;
      const b = a + ((i & 7) - 3.5) * 0.2;
      if (puddleHere(camera.position.x + Math.sin(b) * d, camera.position.z - Math.cos(b) * d, open)) return true;
    }
    return false;
  }

  function resize(tier, buf) {
    const k = tier > 3 ? 1 : tier > 2 ? 0.6 : 0.5;
    const cap = tier > 3 ? 2048 : tier > 2 ? 1024 : 768;
    const s = Math.min(1, cap / (buf.x * k)) * k;
    const w = Math.max(64, Math.round(buf.x * s));
    const h = Math.max(32, Math.round(buf.y * s));
    if (!target) {
      target = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
      // Finished colours, as on the screen: that is the space the water works in.
      target.isXRRenderTarget = true;
      target.texture.name = 'mirror';
      MATTER.tMirror.value = target.texture;
    } else if (target.width !== w || target.height !== h) target.setSize(w, h);
  }

  function aim() {
    // The eye goes as far below the surface as it was above it.
    const e = camera.position;
    cam.position.set(e.x, 2 * level0 - e.y, e.z);
    camera.getWorldDirection(_dir);
    cam.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    cam.up.y = -cam.up.y;
    _at.set(e.x + _dir.x, 2 * level0 - e.y - _dir.y, e.z + _dir.z);
    // Reflected twice over, which is a turn: the picture comes out left for
    // right, and the matrix below, reading it from the same eye, puts it back.
    cam.lookAt(_at);
    cam.far = camera.far;
    cam.near = camera.near;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    MATTER.uMirror.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // Tip the near plane until it lies in the surface, so that nothing under
    // the water or under the ground can hang into the picture.
    _pt.set(0, level0 - 0.02, 0);
    _plane.setFromNormalAndCoplanarPoint(_up, _pt).applyMatrix4(cam.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const p = cam.projectionMatrix.elements;
    _q.set((Math.sign(_clip.x) + p[8]) / p[0], (Math.sign(_clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    _clip.multiplyScalar(2 / _clip.dot(_q));
    p[2] = _clip.x; p[6] = _clip.y; p[10] = _clip.z + 1; p[14] = _clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  /**
   * @param {number} now seconds, the camera's own clock: it stands still in a pause
   * @param {boolean} force draw it even though nothing on screen shows it. For the loading card.
   */
  function render(tier, buf, look, cinematic, now, force = false) {
    out.on = false;
    MATTER.uMirrorOn.value = 0;
    if (dead || tier < 2 || cinematic || !look) { strength = 0; until = -1; _last.y = 1e6; return; }
    if (age-- <= 0) { scan(); age = 45; }
    // A puddle at the corner of the eye can slip between the points that look for
    // one. Without a moment's grace every other puddle blinks when it does, and
    // without the fade the far ones light up all at once. After a cut there is
    // nothing to fade from.
    if (reflecting(look)) until = now + LINGER;
    const want = force || until >= now ? 1 : 0;
    const cut = force || _last.distanceToSquared(camera.position) > 16;
    strength = cut ? want : Math.min(1, Math.max(0, strength + Math.sign(want - strength) * Math.max(0, now - clock) * FADE));
    _last.copy(camera.position);
    clock = now;
    if (camera.position.y < 0.4 || strength <= 0) return;
    const made = target;
    resize(tier, buf);
    aim();

    const first = water && water.visible && Math.abs(water.position.z - lakeCentreZ(0)) < 1 && camera.position.z > water.position.z - 44;
    for (const o of list) if (o.visible) { o.visible = false; hidden.push(o); }
    if (first) for (const o of secret) if (o.visible) { o.visible = false; hidden.push(o); }
    for (const t of thin) t.m.geometry = t.far;
    const keepTarget = renderer.getRenderTarget();
    const keepAuto = renderer.shadowMap.autoUpdate;
    const keepBg = scene.background;
    const keepAlpha = renderer.getClearAlpha();
    renderer.getClearColor(_keep);
    const level = MATTER.uMatter.value.x;
    const taps = MATTER.uMatter.value.z;
    renderer.shadowMap.autoUpdate = false;
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    MATTER.uMatter.value.x = 0;           // no highlights, no grain: it is a reflection of a reflection
    MATTER.uMatter.value.z = 5;
    FACE.uHeld.value = level0 > 0 ? 0 : look.night || 0;      // lamplight for the puddles: see the film curve in atmosphere.js
    MATTER.uMirrored.value = 1 + FACE.uHeld.value;
    try {
      renderer.setRenderTarget(target);
      if (made !== target) {
        const gl = renderer.getContext();
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { dead = true; return; }
      }
      renderer.clear();
      renderer.render(scene, cam);
      const ri = renderer.info.render;
      gpu.calls = ri.calls;
      gpu.triangles = ri.triangles;
      out.on = true;
      MATTER.uMirrorOn.value = strength;
    } catch {
      // The picture itself comes after this. Better one without a reflection.
      dead = true;
    } finally {
      MATTER.uMatter.value.x = level;
      MATTER.uMatter.value.z = taps;
      MATTER.uMirrored.value = 0;
      for (const o of hidden) o.visible = true;
      hidden.length = 0;
      for (const t of thin) t.m.geometry = t.near;
      scene.background = keepBg;
      renderer.setClearColor(_keep, keepAlpha);
      renderer.shadowMap.autoUpdate = keepAuto;
      renderer.setRenderTarget(keepTarget);
    }
    if (force) { strength = 0; _last.y = 1e6; }     // it was only a rehearsal
  }
  return out;
}
