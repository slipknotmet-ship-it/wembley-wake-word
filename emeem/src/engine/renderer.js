import { aimSeeThrough } from './see.js';
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { state as globalState } from '../core/state.js';
import { SKY, createSkyDome, buildEnvironments } from './atmosphere.js';
import { createLook } from './look.js';
import { LYING, KNOT, KNOT0 } from './field.js';
import { createPost } from './post.js';
import { canDrawHalfFloat } from './upscale.js';
import { TIERS, STUDIO, budgetSteps, grade, pickLens, isComputer } from './quality.js';
import { buildNoise, tickMatter, MATTER, BUILD } from './matter.js';
import { createSoftShadows } from './shadows.js';
import { createMirror } from './mirror.js';

/**
 * engine/renderer.js
 *
 * Owns the WebGL renderer, the scene graph root, the atmosphere (fog + sky),
 * the two lights and the fixed-heading chase camera.
 *
 * Two things in here are load-bearing for the whole game's look:
 *   1. `dread` (0..1) drives every colour in the scene from a bright afternoon
 *      to a red-black nightmare. This module owns the *smoothing* of it; the
 *      level system only publishes the target.
 *   2. The camera never rotates. It sits on +Z behind the player and looks
 *      toward -Z, forever. A D-pad plus a rotating camera is motion sickness
 *      on a phone, so the heading is nailed down and only the position eases.
 */

// ---------------------------------------------------------------------------
// Module-scope scratch. Nothing in the per-frame path is allowed to allocate:
// on a mobile GPU/JS heap a Vector3 per frame is a guaranteed GC hitch every
// few seconds, which reads as a stutter in a game that is all about running.
// ---------------------------------------------------------------------------
const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _shakeOffset = new THREE.Vector3();
const _sunOffset = new THREE.Vector3();
const _sunAnchor = new THREE.Vector3();

/**
 * Sun direction. It sits BEHIND and above the camera, not in front of it.
 *
 * With the sun past the scene on -Z every surface turned toward the player was
 * backlit and read as a black silhouette. Behind the lens it lights the faces
 * you actually see, and the off-axis x keeps enough raking shadow for things
 * to have form.
 *
 * It is the SAME direction in every biome and at every hour. Only its colour
 * and strength change. A sun that swung between biomes would drag every shadow
 * on screen across the ground while you walked.
 */
const SUN_DIR = new THREE.Vector3(-0.56, 0.68, 0.47).normalize();
/** Two axes across the sun's beam, for snapping the shadow map to its texels. */
const SUN_RIGHT = new THREE.Vector3(0, 1, 0).cross(SUN_DIR).normalize();
const SUN_UP = new THREE.Vector3().copy(SUN_DIR).cross(SUN_RIGHT).normalize();
/**
 * The sun's shadow box. Half its width; how far ahead of you its middle lies; how
 * far up the sun sits and how deep the box is, because trees are 20 m tall; and
 * the bias. Studio's is twice as wide (quality.js) with a map twice as fine, so
 * its shadows are as sharp and reach into the haze: the line where they begin
 * used to walk along in front of you in plain sight. Its bias is the same four
 * centimetres, as a share of a deeper box.
 */
const SUN_BOX = { half: 24, ahead: 11, up: 60, far: 60 * 2.2, bias: -0.0003 };
const SUN_BOX_WIDE = { half: TIERS[STUDIO].box, ahead: TIERS[STUDIO].ahead, up: 92, far: 160, bias: -0.000247 };

/** Height above the player's origin that the camera aims at (chest of the hand). */
const LOOK_HEIGHT = 0.8;

/** Peak positional jitter in metres at shake = 1. */
const SHAKE_XY = 0.22;
const SHAKE_Z = 0.11;

/** Extra degrees of FOV when the monster is right on top of you. */
const FOV_PROXIMITY_PUSH = 5.0;
/** How fast the FOV eases toward its target (per second). */
const FOV_LERP = 4.0;
/** Rate that state.dread chases level.dread (per second). Deliberately slow -
 *  the world should curdle over a couple of seconds, not snap. */
const DREAD_LERP = 0.6;

/**
 * Frame-rate independent exponential damping.
 * `1 - e^(-rate*dt)` is the correct blend factor for "approach the target with
 * a time constant of 1/rate seconds"; a raw `rate * dt` lerp changes its feel
 * with the frame rate and explodes past dt = 1/rate.
 */
function damp(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Cheap deterministic jitter in [-1, 1]. A product of two incommensurate sines
 * looks random enough for camera shake, costs two sin() calls, and - unlike
 * Math.random() - is stable across a paused frame so the shake never pops.
 */
function noise(t, seed) {
  return Math.sin(t * (1.0 + seed * 0.31) + seed * 2.399) *
         Math.sin(t * (0.37 + seed * 0.17) + seed * 5.113);
}

/**
 * @param {HTMLCanvasElement} canvasEl
 * @param {{level:number}} [quality]  starting quality tier, see quality.js
 */
export function createRenderer(canvasEl, quality) {
  const startLevel = (quality && quality.level) ?? 2;
  let tier = TIERS[startLevel];
  /** This page began at studio. It keeps the larger shaders and counts pixels, whatever it steps down to. */
  const studio = startLevel === STUDIO;
  // What the picture goes through between the scene and the screen, decided once:
  // whether the screen itself is multisampled cannot be changed afterwards, and
  // smoothing edges the scene is never drawn onto would be paid for and unseen.
  const lens = pickLens(startLevel);
  if ((lens.up || lens.lens) && !canDrawHalfFloat()) lens.up = lens.lens = false;
  const lensed = lens.up || lens.lens;
  lens.studio = studio;
  // A phone that starts at the bottom stays there, and gets shaders to match.
  BUILD.lean = tier === TIERS[0];
  BUILD.studio = studio;
  const level = () => (BUILD.lean ? 0 : grade(TIERS.indexOf(tier)));

  // ------------------------------------------------------------- renderer
  const renderer = new THREE.WebGLRenderer({
    canvas: canvasEl || undefined,
    antialias: !lensed,
    powerPreference: 'high-performance',
    alpha: false,
    stencil: false,
    depth: true,
  });

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.autoClear = true;

  if (CONFIG.render.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  } else {
    renderer.shadowMap.enabled = false;
  }

  // ---------------------------------------------------------------- scene
  const scene = new THREE.Scene();
  // Only ever seen for the instant before the photographs arrive. After that
  // the sky dome covers it; it is kept as the plain-colour version of the haze
  // for anything that needs one.
  scene.background = new THREE.Color(0x9fb0bb);
  scene.fog = new THREE.Fog(0x9fb0bb, CONFIG.world.fogNear, CONFIG.world.fogFar);

  // --------------------------------------------------------------- lights
  // The ambient light is MEASURED: nine numbers per sky, taken from the same
  // photograph you are looking at, so a rock's shaded side is the colour that
  // sky would really make it.
  const ambient = new THREE.LightProbe();
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = !!CONFIG.render.shadows;

  let box = SUN_BOX;
  function setSunBox() {
    box = tier.box ? SUN_BOX_WIDE : SUN_BOX;
    const sc = sun.shadow.camera;
    sc.left = -box.half;
    sc.right = box.half;
    sc.top = box.half;
    sc.bottom = -box.half;
    sc.near = 1;
    sc.far = box.far;
    sc.updateProjectionMatrix();
    // Casters are drawn from their far side, so very little of this is needed, and
    // whatever there is lifts a shadow off the foot of the thing that throws it.
    sun.shadow.bias = box.bias;
  }
  setSunBox();
  sun.position.copy(SUN_DIR).multiplyScalar(box.up);

  let shadowMapSize = tier.shadow;
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2.2;

  scene.add(sun);
  // The target must live in the graph for its matrixWorld to be refreshed.
  scene.add(sun.target);

  // --------------------------------------------------------------- camera
  const camera = new THREE.PerspectiveCamera(
    CONFIG.camera.fov,
    (typeof window !== 'undefined' && window.innerHeight > 0)
      ? window.innerWidth / window.innerHeight
      : 16 / 9,
    CONFIG.camera.near,
    CONFIG.camera.far,
  );
  scene.add(camera);

  /**
   * THE DEATH CAMERA.
   *
   * The chase camera never rotates - that is the single rule the whole game is
   * framed around, and it is why you can read the world at speed. But the one
   * moment it costs you something is the moment you are caught: the creature is
   * on top of you, filling the frame from behind, and the face that has been
   * building all run is the one thing you cannot see.
   *
   * So the fixed heading is abandoned exactly once, after the run is over, when
   * there is nothing left to read. The camera swings to the far side of the
   * hand and looks back along the line the creature came in on, which puts the
   * hand in the foreground and the face over it.
   *
   * It is armed by main.js on 'caught' and cleared by reset(), so it can never
   * be running during play.
   */
  const DEATH_DIST = 6.0;      // metres back from the hand, along the kill line
  const DEATH_HEIGHT = 2.4;    // metres up. Low enough to look UP at the face.
  const DEATH_LERP = 3.2;      // deliberate, not a snap
  /** Rig-local height of the face, so the aim tracks the creature's growth. */
  const FACE_Y = 2.75;
  /** ...and the top of its head. */
  const CROWN_Y = 3.55;
  /** Ways round to try, in order, when a wall is where the kill camera wants to be. */
  const DEATH_SWINGS = [0, 0.6, -0.6, 1.05, -1.05, 1.5, -1.5];
  let deathSwing = null;
  let deathCam = false;
  const _kill = new THREE.Vector3();

  /**
   * A CINEMATIC OVERRIDE, for the waterfall.
   *
   * When set, the chase rig is bypassed entirely and the camera is put exactly
   * where it is told, with no easing: the cutscene computes its own smooth path
   * and a second smoothing on top of it would drag the camera behind its own
   * choreography. Cleared by reset() and by the cutscene itself, so it can
   * never survive into play.
   */
  let cinePos = null;
  let cineLook = null;
  /** Cutscene field of view, or 0 to leave the chase camera's own alone. */
  let cineFov = 0;

  // Camera state kept outside camera.position so shake can be layered on top
  // without feeding back into the smoothing.
  const camBase = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  let showAmt = 0;            // metres the camera has stepped back to show him, and the most it does
  const SHOW_BACK = 11;
  let currentFov = CONFIG.camera.fov;
  let appliedFov = CONFIG.camera.fov;
  // Own clock: state.time freezes while dead/menu but shake and dread must
  // keep animating (the death shake happens *after* phase flips to 'dead').
  let elapsed = 0;

  // ----------------------------------------------------------- atmosphere
  /** Set once the photographs are in. Until then there is only a flat colour. */
  let look = null;
  let dome = null;
  let envs = null;
  let lights = null;
  let skyMean = null;
  let skies = null;
  let envName = '';
  /** Studio's own light: engine/studio/light.js. Nothing anywhere else. */
  let relit = null;

  function setSky(assets) {
    skies = assets.skies;
    look = createLook(skies);
    dome = createSkyDome(assets.skyInfo);
    scene.add(dome.mesh);
    const lit = buildEnvironments(renderer, skies, SUN_DIR);
    envs = lit.env;
    lights = lit.light;
    skyMean = lit.mean;
    buildNoise();
    MATTER.tLightA.value = MATTER.tLightB.value = lights.forest;
    MATTER.uSlant.value.set(SUN_DIR.x / SUN_DIR.y, SUN_DIR.z / SUN_DIR.y);
    // Never leave a sampler empty: three binds a 1x1 black texture for null.
    SKY.skyPA.value = SKY.skyPB.value = skies.forest.pano;
    setDread(0, globalState.player.pos.x, globalState.player.pos.z);
  }

  /**
   * Paints the whole atmosphere for a dread value at a place. Everything comes
   * out of look.js in one piece, so sky, fog and light always agree.
   */
  function setDread(t, x, z) {
    if (!look) return;
    const L = look.resolve(clamp01(t), Number.isFinite(x) ? x : 0, Number.isFinite(z) ? z : 0, globalState.env);
    if (relit) relit.light(L, SKY, LYING, L.road ? Math.round((LYING.uLieFrom.value - KNOT0) / KNOT) : -1);
    const A = skies[L.skyA];
    const B = skies[L.skyB];
    SKY.skyPA.value = A.pano;
    SKY.skyPB.value = B.pano;
    MATTER.tLightA.value = lights[L.skyA];
    MATTER.tLightB.value = lights[L.skyB];
    tickMatter(elapsed, L, level());
    dome.uniforms.skyFA.value = A.front;
    dome.uniforms.skyFB.value = B.front;
    dome.uniforms.uNight.value = L.stars;
    dome.uniforms.uTime.value = elapsed;

    scene.fog.near = L.near;
    scene.fog.far = L.far;
    scene.fog.color.copy(L.haze);
    scene.background.copy(L.haze);

    sun.color.copy(L.sun);
    sun.intensity = L.sunI;
    for (let i = 0; i < 9; i++) ambient.sh.coefficients[i].copy(L.sh[i]);

    // Reflections cannot be blended between two maps, so they switch at the
    // middle of a boundary and dip on the way through to hide it.
    const name = L.w > 0.5 ? L.skyB : L.skyA;
    if (name !== envName) { envName = name; scene.environment = envs[name]; }
    scene.environmentIntensity = L.envI * (1 - 0.55 * (1 - Math.abs(L.w * 2 - 1)) * (L.w > 0 ? 1 : 0));
    // Slightly hotter at full dread, so there is still something to see by.
    renderer.toneMappingExposure = lerp(1.05, 1.22, clamp01(t));
  }

  // ------------------------------------------------------------- helpers
  /** Snaps the camera rig onto a player position with no easing. */
  function snapTo(playerPos) {
    camBase.set(
      playerPos.x,
      playerPos.y + CONFIG.camera.height,
      playerPos.z + CONFIG.camera.distance,
    );
    lookTarget.set(
      playerPos.x,
      playerPos.y + LOOK_HEIGHT,
      playerPos.z - CONFIG.camera.lookAhead,
    );
    camera.position.copy(camBase);
    camera.lookAt(lookTarget);
  }

  /**
   * Keeps the sun's tight shadow box centred on the action. A 40-unit ortho box
   * pinned at the origin loses every shadow about five seconds into a run, so
   * the light and its target ride along with the player.
   */
  function followShadowCamera(playerPos) {
    if (!sun.castShadow) return;
    // Slide the box only in whole texels ACROSS the beam. Anything finer makes
    // every shadow edge crawl as the camera glides.
    const texel = (box.half * 2) / shadowMapSize;
    // Biased ahead (toward -Z): what you are about to reach needs its shadow,
    // what is behind the camera does not. In the gorge the camera looks back, and a
    // box that lies far ahead would miss everything in the picture.
    const gorge = !!(look && look.out.gorge);
    _sunAnchor.set(playerPos.x, 0, playerPos.z - (gorge && tier.box ? 0 : box.ahead));
    const r = _sunAnchor.dot(SUN_RIGHT);
    const u = _sunAnchor.dot(SUN_UP);
    _sunAnchor.addScaledVector(SUN_RIGHT, Math.round(r / texel) * texel - r);
    _sunAnchor.addScaledVector(SUN_UP, Math.round(u / texel) * texel - u);
    _sunOffset.copy(SUN_DIR).multiplyScalar(box.up);
    // In the gorge the camera looks back the way you came, so the sun comes round
    // behind it: a waterfall lit from in front is a grey sheet.
    if (gorge) _sunOffset.z = -_sunOffset.z;

    sun.target.position.copy(_sunAnchor);
    sun.position.copy(_sunAnchor).add(_sunOffset);
    sun.target.updateMatrixWorld();
  }

  /** Changes quality while running. Antialiasing is fixed when the context is made. */
  function setTier(level) {
    tier = TIERS[level] || tier;
    step = 0;
    setLens();
    setSunBox();
    if (post) post.cut();
    if (tier.shadow !== shadowMapSize) {
      shadowMapSize = tier.shadow;
      sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    lastDpr = -1;
    resize();
  }

  // -------------------------------------------------------------- resize
  // Last applied backbuffer geometry. Assigning canvas.width/height reallocates
  // the drawing buffer even when the value is unchanged, and Android Chrome
  // fires 'resize' repeatedly while the URL bar animates - so a resize that
  // changes nothing has to be a genuine no-op, not a per-event realloc.
  let lastW = -1;
  let lastH = -1;
  let lastDpr = -1;

  function resize() {
    if (typeof window === 'undefined') return;
    const w = Math.max(1, window.innerWidth | 0);
    const h = Math.max(1, window.innerHeight | 0);

    // The single biggest mobile win in the whole renderer. An S25 Ultra reports
    // devicePixelRatio ~3.0+; at 3x we would be shading ~2.25x the fragments of
    // a 2x buffer for a difference nobody can see at arm's length. Re-read on
    // every resize because DPR changes on rotation and on external displays.
    const dpr = Math.min(
      (typeof window.devicePixelRatio === 'number' && window.devicePixelRatio > 0)
        ? window.devicePixelRatio
        : 1,
      CONFIG.render.maxPixelRatio,
      post && lens.up ? tier.up.dpr : tier.dpr,
    );

    if (w === lastW && h === lastH && dpr === lastDpr) return;
    lastW = w;
    lastH = h;
    lastDpr = dpr;

    renderer.setPixelRatio(dpr);
    // updateStyle = false: index.html already sizes the canvas with fixed inset
    // + 100%/100%, and letting three write inline px sizes fights the safe-area
    // layout on notched devices.
    renderer.setSize(w, h, false);
    if (studio) setSteps();

    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /**
   * main.js already wires window 'resize'. On Android Chrome and inside the
   * Capacitor WebView the height change when the URL bar hides - and sometimes
   * a rotation - only surfaces as an orientationchange or a visualViewport
   * event, which would otherwise leave the backbuffer letterboxed until the
   * next real window resize. Registered once per renderer (createRenderer is
   * called exactly once per page), and resize() above is a no-op when nothing
   * actually changed, so the extra sources cost nothing.
   */
  function watchViewport() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onViewportChange = () => resize();
    try {
      window.addEventListener('orientationchange', onViewportChange);
      const vv = window.visualViewport;
      if (vv && typeof vv.addEventListener === 'function') {
        vv.addEventListener('resize', onViewportChange);
      }
    } catch { /* non-DOM host: nothing to listen to */ }
  }

  /** How far back from `p` along (dx, dz) nothing stands in the way, up to `dist`. */
  function roomBehind(world, p, dx, dz, dist) {
    for (let d = 1.2; d <= dist + 0.6; d += 0.7) {
      _cMin.set(p.x + dx * d - 0.45, p.y + 1.6, p.z + dz * d - 0.45);
      _cMax.set(p.x + dx * d + 0.45, p.y + 2.8, p.z + dz * d + 0.45);
      if (world.queryAABB(_cMin, _cMax, _cHits).length) return d - 0.7;
    }
    return dist + 0.6;
  }

  // -------------------------------------------------------------- update
  const _cMin = new THREE.Vector3();
  const _cMax = new THREE.Vector3();
  const _cHits = [];
  /** Nothing taller than a boulder along the ground from `p`, out to `dist`. */
  function clearLine(world, p, dx, dz, dist) {
    for (let d = 1.2; d <= dist + 0.4; d += 0.7) {
      const x = p.x + dx * d;
      const z = p.z + dz * d;
      _cMin.set(x - 0.45, p.y + 1.6, z - 0.45);
      _cMax.set(x + 0.45, p.y + 2.8, z + 0.45);
      if (world.queryAABB(_cMin, _cMax, _cHits).length) return false;
    }
    return true;
  }

  function update(dt, ctx) {
    const S = (ctx && ctx.state) || globalState;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, CONFIG.render.maxDelta) : 0;
    elapsed += step;

    // 1. Dread smoothing. This module is the sole owner of state.dread; the
    //    level table only ever publishes the target value.
    const targetDread = clamp01((S.level && S.level.dread) || 0);
    S.dread = step > 0 ? damp(S.dread || 0, targetDread, DREAD_LERP, step) : (S.dread || 0);
    if (Math.abs(S.dread - targetDread) < 0.001) S.dread = targetDread;

    // 2. Atmosphere.
    setDread(S.dread, S.player.pos.x, S.player.pos.z);

    const pp = S.player.pos;

    // 3. Chase camera - fixed heading, position only. Desired rig position is
    //    straight behind the player on +Z and above it; there is no yaw term
    //    anywhere in here on purpose (see the header note).
    _desiredPos.set(
      pp.x,
      pp.y + CONFIG.camera.height,
      pp.z + CONFIG.camera.distance,
    );
    _desiredLook.set(
      pp.x,
      pp.y + LOOK_HEIGHT,
      pp.z - CONFIG.camera.lookAhead,
    );
    // [cars] A driver needs to see further than a runner: back, up, and looking
    // on down the road. car.js eases the 0..1 in and out.
    const pull = S.camera.pull || 0;
    _desiredPos.y += 1.0 * pull;
    _desiredPos.z += 2.1 * pull;
    _desiredLook.z -= 3.5 * pull;
    // [hazards] A stone has just put him on his back behind you, and that is worth
    // seeing: some steps back for two seconds, until he is in the picture. The
    // heading stays as it is, so left is still left. As far as there is room: with
    // a tree in the way it stops short of it.
    const him = S.monster, back = him.pos.z - pp.z;
    let see = 0;
    if (S.camera.show > 0 && back > 0.5 && back < SHOW_BACK + 4 && Math.abs(him.pos.x - pp.x) < 7) {
      see = Math.min(SHOW_BACK, back + 4.2 + 1.3 * him.scale - CONFIG.camera.distance);
      const world = ctx && ctx.world, sx = 0.45 * (him.pos.x - pp.x), sz = CONFIG.camera.distance + see, len = Math.hypot(sx, sz);
      if (world && see > 0) see = Math.min(see, roomBehind(world, pp, sx / len, sz / len, len) - CONFIG.camera.distance - 0.5);
    }
    showAmt = damp(showAmt, Math.max(0, see), see > showAmt ? 7 : 2.2, step);
    if (showAmt > 0.01) { _desiredPos.z += showAmt; _desiredPos.y += Math.min(0.45, 0.10 * showAmt); _desiredPos.x += 0.45 * (him.pos.x - pp.x) * Math.min(1, showAmt / 4); }

    // 3a. A cutscene owns the camera outright while it is running.
    if (cinePos && cineLook) {
      camBase.copy(cinePos);
      lookTarget.copy(cineLook);
      // The cutscene owns the lens too. Written straight through rather than
      // damped: the path already eases, and a second smoothing here would drag
      // the zoom behind the move it is supposed to be part of.
      if (cineFov && Math.abs(cineFov - appliedFov) > 0.01) {
        appliedFov = cineFov;
        currentFov = cineFov;
        camera.fov = cineFov;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(camBase);
      camera.lookAt(lookTarget);
      followShadowCamera(pp);
      return;
    }

    // 3b. ...unless the run just ended, in which case go and look at it.
    let lerpRate = 0;
    if (deathCam && S.monster && S.monster.pos) {
      const mp = S.monster.pos;
      let ux = mp.x - pp.x;
      let uz = mp.z - pp.z;
      const len = Math.hypot(ux, uz);
      if (len > 0.05) { ux /= len; uz /= len; }
      // Caught dead-centre, there is no line to swing along. Fall back to the
      // heading the chase camera already has, which at least keeps the move
      // small instead of throwing the camera at a random azimuth.
      else { ux = 0; uz = 1; }

      // Far enough back that the hand and the crown of its head are both in the
      // picture however big it has grown, and aimed at the middle of the two.
      const scl = (S.monster.scale) || 1;
      const crown = mp.y + CROWN_Y * scl - pp.y - DEATH_HEIGHT;
      const room = CONFIG.camera.fov * (Math.PI / 180) * 0.84;
      let dist = DEATH_DIST;
      let up = 0;
      let down = 0;
      for (; dist < 13; dist += 0.5) {
        up = Math.atan2(crown, dist + len * 0.8);
        down = Math.atan2(DEATH_HEIGHT, dist - 0.7);
        if (up + down < room) break;
      }

      // Behind the hand, looking back down the line the creature came in on -
      // or swung round to one side, if there is a building there. Chosen once:
      // a camera that changed its mind would be worse than the wall.
      if (deathSwing === null) {
        const world = ctx && ctx.world;
        deathSwing = 0;
        for (const a of DEATH_SWINGS) {
          if (!world || clearLine(world, pp, -(ux * Math.cos(a) - uz * Math.sin(a)), -(ux * Math.sin(a) + uz * Math.cos(a)), dist)) { deathSwing = a; break; }
        }
      }
      const vx = ux * Math.cos(deathSwing) - uz * Math.sin(deathSwing);
      const vz = ux * Math.sin(deathSwing) + uz * Math.cos(deathSwing);
      _desiredPos.set(pp.x - vx * dist, pp.y + DEATH_HEIGHT, pp.z - vz * dist);
      _kill.set((pp.x + mp.x) * 0.5, pp.y + DEATH_HEIGHT, (pp.z + mp.z) * 0.5);
      _kill.y += Math.tan((up - down) * 0.5) * Math.hypot(_kill.x - _desiredPos.x, _kill.z - _desiredPos.z);
      _desiredLook.copy(_kill);
      lerpRate = DEATH_LERP;
    }

    if (step > 0) {
      const posA = 1 - Math.exp(-(lerpRate || CONFIG.camera.followLerp) * step);
      const lookA = 1 - Math.exp(-(lerpRate || CONFIG.camera.lookLerp) * step);
      camBase.lerp(_desiredPos, posA);
      lookTarget.lerp(_desiredLook, lookA);
    }

    // 5. FOV push (applied before lookAt, it only affects projection). A wider
    //    lens as the monster closes stretches the world outward and sells the
    //    "it's right behind you" panic without touching the rig.
    const prox = clamp01((S.monster && S.monster.proximity) || 0);
    const targetFov = CONFIG.camera.fov + FOV_PROXIMITY_PUSH * prox * prox + 5 * pull;   // [cars]
    currentFov = step > 0 ? damp(currentFov, targetFov, FOV_LERP, step) : targetFov;
    if (Math.abs(currentFov - appliedFov) > 0.01) {
      appliedFov = currentFov;
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }

    camera.position.copy(camBase);
    camera.lookAt(lookTarget);

    // 4. Shake. Applied *after* lookAt so the aim direction stays rock steady
    //    and only the eye point rattles - shaking the look target instead makes
    //    the whole horizon swim and is unplayable on a small screen.
    let shake = S.camera.shake || 0;
    if (shake > 0.0005) {
      const amt = Math.min(shake, 1.6);
      // Squared response: small bumps stay subtle, a death-shake really hits.
      const mag = amt * amt;
      const t = elapsed * 46;
      _shakeOffset.set(
        noise(t, 0) * SHAKE_XY * mag,
        noise(t, 1) * SHAKE_XY * mag,
        noise(t, 2) * SHAKE_Z * mag,
      );
      camera.position.add(_shakeOffset);

      if (step > 0) {
        // Exponential decay at shakeDecay per second: never overshoots into a
        // negative amount the way a linear subtract does on a long frame.
        shake *= Math.exp(-CONFIG.camera.shakeDecay * step);
        S.camera.shake = shake < 0.002 ? 0 : shake;
      }
    } else if (shake !== 0) {
      S.camera.shake = 0;
    }

    // Shadow box rides with the player, every frame, cheap.
    followShadowCamera(pp);
  }

  // -------------------------------------------------------------- render
  // ------------------------------------------------------------- portrait
  /**
   * A live head-and-shoulders render of the Protector, drawn as a small inset
   * over the main frame so the player can watch his face escalate without
   * turning round - which the fixed-heading camera does not let them do.
   *
   * It is a second pass over the SAME scene rather than a second scene, so the
   * subject is lit by the same sun and carries the same expression it has in
   * the world. The cost is kept low by rendering only layer PORTRAIT_LAYER:
   * the monster enables that layer on itself, everything else stays on layer 0
   * and is skipped entirely, so the pass draws one creature into a ~110px box.
   */
  const PORTRAIT_LAYER = 1;
  /** Radians off dead-on, so the portrait catches the key light. */
  const PORTRAIT_AZIMUTH = -0.34;
  const PORTRAIT_KEY = 3.1;
  const PORTRAIT_FILL = 1.5;
  const portraitCam = new THREE.PerspectiveCamera(30, 1, 0.05, 40);
  portraitCam.layers.set(PORTRAIT_LAYER);
  const portraitBg = new THREE.Color(0x140a12);

  /**
   * A key light that exists only for the portrait.
   *
   * Boosting the sun does nothing here: the creature's face is on its CHEST and
   * its chest faces the player, while the sun deliberately sits behind the
   * player so the world is front-lit. The portrait is therefore looking at the
   * one surface the sun never reaches, and a brighter sun just brightens its
   * back.
   *
   * Its layers are set to the portrait layer, so it can only ever touch the
   * creature. It stays in the scene permanently at ZERO intensity and is only
   * turned up for the pass - toggling `visible` would change the light count
   * and make three.js recompile every material in the scene, every frame.
   */
  const portraitKey = new THREE.DirectionalLight(0xfff1e2, 0);
  portraitKey.layers.set(PORTRAIT_LAYER);
  scene.add(portraitKey);
  scene.add(portraitKey.target);
  const portraitFill = new THREE.HemisphereLight(0xd8e6ff, 0x40202c, 0);
  portraitFill.layers.set(PORTRAIT_LAYER);
  scene.add(portraitFill);
  let portraitSubject = null;
  let portraitRect = null;      // { x, y, w, h } in CSS pixels, top-left origin
  const _pSubject = new THREE.Vector3();
  const _pOffset = new THREE.Vector3();
  const _keepClear = new THREE.Color();

  /**
   * @param {THREE.Object3D|null} obj the thing to frame
   * @param {object} [opts] { height } metres above the subject origin to aim at
   */
  /**
   * @param {THREE.Object3D|null} obj  the thing to frame
   * @param {{height?:number, dist?:number, lift?:number}} [opts]
   *   height - metres above the subject's own origin to aim at
   *   dist   - metres to stand back. Bigger fits more in.
   *   lift   - metres the camera rides above the aim point.
   *   front  - metres in front of the subject's origin to aim at.
   * All three are in the subject's UNSCALED space and are multiplied by the
   * rig's scale at render time, so the framing holds as the creature grows.
   */
  function setPortraitSubject(obj, opts) {
    portraitSubject = obj ? {
      obj,
      height: (opts && opts.height) || 2.9,
      dist: (opts && opts.dist) || 3.1,
      lift: (opts && opts.lift !== undefined) ? opts.lift : 0.30,
      front: (opts && opts.front) || 0,
    } : null;
  }

  /** @param {object|null} rect { x, y, w, h } in CSS pixels, or null to hide. */
  function setPortraitRect(rect) {
    portraitRect = rect && rect.w > 0 && rect.h > 0 ? rect : null;
  }

  /** How round his frame's corners are, in CSS pixels: .emhud-porthole in hud.js. */
  const PORTRAIT_CORNER = 12;
  let portraitFrame = null;
  const CORNER = 'max( abs( vUv - 0.5 ) * uBox.xy - uBox.xy * 0.5 + uBox.z, 0.0 )';
  function createPortraitFrame() {
    // Where the screen itself is multisampled he needs no picture of his own, and
    // one would be a fifth of a frame on the lowest level. A rounded hole in the
    // depth is enough: nothing passes outside it.
    const target = lensed ? new THREE.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' }) : null;
    if (target) target.isXRRenderTarget = true;   // tone mapped as it is drawn; see post.js
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 1, 3, -1, 1, -1, 3, 1], 3));
    const m = new THREE.Mesh(tri, new THREE.ShaderMaterial({
      name: 'portrait', toneMapped: false, depthFunc: THREE.AlwaysDepth,
      depthTest: !target, depthWrite: !target, transparent: !!target,
      uniforms: { tA: { value: target && target.texture }, uBack: { value: portraitBg }, uBox: { value: new THREE.Vector4(1, 1, 0, 1) } },   // width, height, corner, pixels to each
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position, 1.0 ); }',
      // Cut to the shape of the frame laid over it, whose corners he used to stick out of.
      fragmentShader: target ? `varying vec2 vUv; uniform sampler2D tA; uniform vec4 uBox;
        void main() {
          vec2 d = ${CORNER};
          gl_FragColor = vec4( texture2D( tA, vUv ).rgb, clamp( 0.5 - ( length( d ) - uBox.z ) * uBox.w, 0.0, 1.0 ) );
        }` : `varying vec2 vUv; uniform vec3 uBack; uniform vec4 uBox;
        void main() {
          if ( length( ${CORNER} ) > uBox.z ) discard;
          gl_FragColor = vec4( uBack, 1.0 );
          #include <colorspace_fragment>
        }`,
    }));
    m.frustumCulled = false;
    m.layers.set(PORTRAIT_LAYER);
    const s = new THREE.Scene();
    s.add(m);
    return { target, scene: s, box: m.material.uniforms.uBox.value };
  }

  function renderPortrait() {
    if (!portraitRect || !portraitSubject || !portraitSubject.obj) return;
    // The waterfall has the screen to itself, and has put him away: without this
    // his frame is an empty black square until the rest of the display has faded.
    if (cinePos) return;
    const s = portraitSubject.obj;
    if (!s.parent) return;                       // not in the scene right now

    s.updateWorldMatrix(true, false);
    _pSubject.setFromMatrixPosition(s.matrixWorld);
    const rig = s.parent;
    const scl = rig.scale ? rig.scale.y : 1;
    const yaw = rig.rotation ? rig.rotation.y : 0;
    // Its face is on its chest, so aim at chest height and stand in FRONT of
    // it - the creature faces -Z in its own frame, rotated by its yaw.
    // A subject can sink below its own origin - the Protector drops into the
    // water without its root moving - and the portrait has no way to see that
    // from a world matrix one node too high. It publishes the drop instead.
    const drop = (s.userData && s.userData.portraitDrop) || 0;
    _pSubject.y += (portraitSubject.height - drop) * scl;
    // The face is on the front of a deep chest. Aimed at the spine, a camera
    // standing to one side sees it slide out of the frame.
    _pSubject.x -= Math.sin(yaw) * portraitSubject.front * scl;
    _pSubject.z -= Math.cos(yaw) * portraitSubject.front * scl;
    const dist = portraitSubject.dist * scl;
    // Stand three-quarters rather than dead-on, biased toward the side the sun
    // comes from. Straight in front of its face is straight into its shadow -
    // the sun is behind the player, so a head-on portrait is backlit and the
    // whole face reads as a black rectangle with two eyes floating in it.
    const az = yaw + PORTRAIT_AZIMUTH;
    _pOffset.set(-Math.sin(az) * dist, portraitSubject.lift * scl, -Math.cos(az) * dist);
    portraitCam.position.copy(_pSubject).add(_pOffset);
    portraitCam.lookAt(_pSubject);

    // setViewport/setScissor take CSS pixels and apply the pixel ratio
    // themselves. Passing device pixels here scales the rectangle twice, which
    // renders the inset at several times its size in the wrong corner and
    // leaves the main view drawn into a fraction of the canvas.
    // Asked for, not worked out from the canvas: a screen of 998.4 pixels is a canvas
    // of 998, and 998 divided and multiplied again was 997 and a black line on top.
    const { x: w, y: h } = renderer.getSize(_screen);
    const px = Math.round(portraitRect.x);
    // The rect is authored top-left like the DOM; WebGL's origin is bottom-left.
    const py = Math.round(h - portraitRect.y - portraitRect.h);
    const pw = Math.round(portraitRect.w);
    const ph = Math.round(portraitRect.h);
    if (pw < 2 || ph < 2 || px + pw < 0 || py + ph < 0) return;

    portraitCam.aspect = pw / ph;
    portraitCam.updateProjectionMatrix();

    // Three things have to be borrowed and put back, or the pass leaks into the
    // next frame: fog would grey the portrait out exactly when it matters, the
    // scene background would repaint the sky over the whole inset, and
    // autoClear plus the clear colour would follow us into the main render.
    const keepFog = scene.fog;
    const keepBg = scene.background;
    const keepAuto = renderer.autoClear;
    // Do NOT rebuild the shadow map for this pass. renderer.render() refreshes
    // it on every call, and a second full 1024x1024 shadow render for a 100px
    // inset is by far the most expensive thing about the portrait - it cost
    // nearly half the frame rate. The map the main pass just built is still
    // valid; the portrait only needs to sample it.
    const keepShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    // Light it from where the portrait camera stands, so the face it is looking
    // at is the face that is lit. Slightly above and to one side of the lens,
    // which is where a key light goes.
    portraitKey.position.copy(portraitCam.position);
    portraitKey.position.y += 1.4 * scl;
    portraitKey.target.position.copy(_pSubject);
    portraitKey.target.updateMatrixWorld();
    portraitKey.intensity = PORTRAIT_KEY;
    portraitFill.intensity = PORTRAIT_FILL;
    renderer.getClearColor(_keepClear);
    const keepAlpha = renderer.getClearAlpha();

    scene.fog = null;
    scene.background = null;
    renderer.autoClear = false;

    renderer.setClearColor(portraitBg, 1);
    if (portraitFrame && portraitFrame.target) {
      // The screen is not multisampled while the lens is on, because the scene
      // never touches it. This does, so it is smoothed in a small picture of its
      // own first and then laid down, with its corners off.
      const k = renderer.getPixelRatio();
      const frame = portraitFrame;
      frame.box.set(pw, ph, PORTRAIT_CORNER, k);
      frame.target.setSize(Math.round(pw * k), Math.round(ph * k));
      renderer.setRenderTarget(frame.target);
      renderer.clear(true, true, false);
      renderer.render(scene, portraitCam);
      renderer.setRenderTarget(null);
      renderer.setViewport(px, py, pw, ph);
      renderer.render(frame.scene, portraitCam);
    } else {
      renderer.setScissorTest(true);
      renderer.setViewport(px, py, pw, ph);
      renderer.setScissor(px, py, pw, ph);
      if (portraitFrame) {
        const depth = renderer.state.buffers.depth;
        depth.setClear(0);                       // as near as can be: nothing gets in front
        renderer.clear(false, true, false);
        depth.setClear(1);
        portraitFrame.box.set(pw, ph, PORTRAIT_CORNER, 1);
        renderer.render(portraitFrame.scene, portraitCam);
      } else renderer.clear(true, true, false);
      renderer.render(scene, portraitCam);
      renderer.setScissorTest(false);
    }

    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
    renderer.setClearColor(_keepClear, keepAlpha);
    renderer.autoClear = keepAuto;
    renderer.shadowMap.autoUpdate = keepShadowAuto;
    portraitKey.intensity = 0;
    portraitFill.intensity = 0;
    scene.fog = keepFog;
    scene.background = keepBg;
  }

  /**
   * Draw-call/triangle counts for the MAIN pass, captured before the portrait
   * pass overwrites them.
   *
   * renderer.info.autoReset is true, so every renderer.render() call clears
   * info.render and refills it with just that pass. render() draws the world
   * and THEN the 100px monster portrait, so anything reading renderer.info
   * afterwards is reading the PORTRAIT: a steady 20 calls and 5,530 triangles
   * that never moves when the world changes, because it is not measuring the
   * world. The smoke suite asserted on that number for a long time, and it was
   * reported as the game's cost. The main pass is really ~186 calls and
   * ~47,500 triangles. Snapshot it here, the one point where it is still true.
   */
  const _buf = new THREE.Vector2();
  const _screen = new THREE.Vector2();
  const gpu = { calls: 0, triangles: 0, points: 0, lines: 0 };

  function render() {
    renderer.getDrawingBufferSize(_buf);
    // A sky may be changed for a sharper one while the game is paused, when nobody asks for the
    // look of the place again: what hangs there now is what is drawn (studio/pack.js).
    if (look) { dome.uniforms.skyFA.value = skies[look.out.skyA].front; dome.uniforms.skyFB.value = skies[look.out.skyB].front; }
    camera.updateMatrixWorld();
    // Before the picture itself: what the water mirrors, and how soft the shadows are.
    mirror.render(tier === TIERS[STUDIO] ? STUDIO : level(), _buf, look ? look.out : null, !!cinePos || !sun.shadow.map, elapsed);
    shade.prepare(level());
    const finishing = post;
    if (finishing) {
      post.resize(_buf.x, _buf.y, lens.up ? steps[step] : 1);
      _buf.set(post.width, post.height);          // what is really being drawn on
    }
    aimSeeThrough(!cinePos && !deathCam && globalState.phase === 'playing', camera, globalState.player.pos, _buf, !!finishing && lens.up, 1 - 0.75 * Math.min(1, showAmt / 4));
    if (finishing) post.begin();
    renderer.render(scene, camera);
    if (finishing) post.end();
    const ri = renderer.info.render;
    gpu.calls = ri.calls;
    gpu.triangles = ri.triangles;
    gpu.points = ri.points;
    gpu.lines = ri.lines;
    if (finishing) drawFinish();
    aimSeeThrough(false);
    renderPortrait();
  }

  // ------------------------------------------------------- the camera's part
  /** Drawing small and rebuilding sharp, the air, the film: see post.js. Null draws straight to the screen. */
  let post = lensed ? createPost(renderer, camera, sun, lens) : null;
  /** What this level spends on them. */
  const spend = { post: 0, taps: 0, steps: 0, studio: false };
  let steps = [1];
  let step = 0;
  const pc = isComputer() ? 1 : 0;
  function setLens() {
    const T = lens.forced && tier.post < 2 ? TIERS[2] : tier;
    spend.post = T.post;
    spend.taps = T.taps[pc];
    spend.steps = T.steps[pc];
    spend.studio = T === TIERS[STUDIO];
    setSteps();
  }
  /** Studio's depend on how large the window is, so resize() asks again. */
  function setSteps() {
    const el = renderer.domElement;
    steps = studio ? budgetSteps(tier.up, el.width * el.height) : pc ? tier.up.pc : tier.up.phone;
  }
  setLens();

  const _focus = new THREE.Vector3();
  const shade = createSoftShadows(renderer, sun, { studio });
  const mirror = createMirror(renderer, scene, camera);
  /** Balls round the hand and the Protector, as the camera sees them: their skin is left as it is. */
  const _keep = [new THREE.Vector4(), new THREE.Vector4()];
  const finishing = { time: 0, focus: 6, blur: 0, dread: 0, x: 0, z: 0, env: null, keep: _keep, floor: new THREE.Vector2(), relit: null };
  function ball(out, p, r) {
    out.set(p.x, p.y + r * 0.5, p.z, 1).applyMatrix4(camera.matrixWorldInverse);
    out.w = r;
  }

  function drawFinish() {
    // Only the staged shots throw the background out of focus. While you are
    // playing you need to see all of it.
    const S = globalState;
    const f = finishing;
    f.blur = 0;
    f.focus = 6;
    if (deathCam) { f.blur = 0.75; f.focus = camera.position.distanceTo(_focus.copy(S.player.pos).setY(1.2)); }
    f.time = elapsed;
    f.dread = S.dread || 0;
    f.x = S.player.pos.x;
    f.z = S.player.pos.z;
    f.env = S.env;
    ball(_keep[0], S.player.pos, HAND_BALL);
    ball(_keep[1], S.monster.pos, HIM_BALL * (S.monster.scale || 1));
    finishing.floor.set(S.player.pos.y, S.monster.pos.y);
    finishing.relit = relit;
    post.finish(spend, look ? look.out : null, f);
  }

  /** Metres round a thing's feet that hold all of it, for following and for keeping its colours. */
  const HAND_BALL = 1.15;
  const HIM_BALL = 2.5;
  const addMover = (getPos, radius, body) => (post && post.upscaler ? post.upscaler.addMover(getPos, radius, body) : () => {});
  /** Found by name the first time it is there: these are built long after this is. */
  const named = (name) => { let o = null; return () => o || (o = scene.getObjectByName(name) || null); };
  // Everybody who moves by themselves, sweets included. The canoe is among them
  // for when you are in it, and the walkers for when they come by. Of the cars only
  // the one you drive: the others stand still, which needs no following.
  for (const who of ['player', 'monster', 'friends', 'boats', 'cars', 'wreck']) addMover(null, 0, named(who));
  if (post && post.upscaler) post.upscaler.addSwarm(named('emeems'));
  if (post && post.upscaler) for (const who of ['props', 'leaves']) post.upscaler.addSway(named(who));
  if (post) post.over(named('water-splash'), named('weather'));

  /** Back to drawing straight to the screen, for good. Nothing on screen is worth a black one. */
  function dropLens(why) {
    console.warn('Lens effects off: ' + why);
    if (portraitFrame && portraitFrame.target) portraitFrame.target.dispose();
    portraitFrame = null;                        // he is drawn the plain way too
    if (!post) return;
    renderer.setRenderTarget(null);
    post.dispose();
    post = null;
    lens.up = lens.lens = false;
    lastDpr = -1;
    resize();
  }

  /**
   * Behind the loading card. Everything that is not part of the scene builds its
   * shaders here, on frames nobody sees: the lens, the picture in the water, and
   * the soft shadows, which find out whether this chip can do them by looking at
   * a real shadow map and reading one value back. In play each would be a hitch.
   */
  async function warm() {
    const keep = renderer.debug.onShaderError;
    let broken = '';
    renderer.debug.onShaderError = (gl, program, vs, fs) => { broken = broken || gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(program) || 'a shader would not build'; };
    try {
      const frame = createPortraitFrame();
      await renderer.compileAsync(frame.scene, portraitCam);
      renderer.properties.get(frame.scene.children[0].material).currentProgram.getUniforms();   // is it any good?
      portraitFrame = frame;
      if (post) await post.warm();
      const gl = renderer.getContext();
      while (gl.getError()) { /* whatever came before is not ours */ }
      rehearse();
      if (!broken && post && !post.sound()) broken = 'a picture could not be made';
      if (!broken && gl.getError()) broken = 'the graphics chip refused a step';
      if (post) post.cut();
    } catch (e) { broken = String((e && e.message) || e); } finally { renderer.debug.onShaderError = keep; }
    if (broken) dropLens(broken);
  }

  /**
   * What throws a shadow is drawn with shaders three picks itself, by what kind of thing it is (one or many,
   * with bones, with holes in its leaves, seen from both sides), and it builds each when the first of its kind
   * comes into the sun's box. compileAsync knows nothing of them. So one of every kind stands in it for the
   * rehearsal. Returns what puts them back.
   */
  function oneOfEachShadow() {
    const seen = new Set(), undo = [];
    const say = (o, k, v) => { if (o[k] !== v) { const was = o[k]; undo.push(() => { o[k] = was; }); o[k] = v; } };
    scene.traverse((o) => {
      if (!o.isMesh || !o.castShadow || !o.geometry) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || !m.visible) return;
      const own = o.customDepthMaterial, g = o.geometry, holes = m.alphaTest > 0;
      const kind = [own ? own.uuid : holes ? m.uuid : '', m.shadowSide === null ? m.side : `s${m.shadowSide}`, m.map ? m.map.channel : '-', holes && !!m.alphaMap,
        !!o.isInstancedMesh, !!(o.isInstancedMesh && o.instanceColor), !!o.isSkinnedMesh, Object.keys(g.morphAttributes).map((k) => g.morphAttributes[k].length).join('.')].join();
      if (seen.has(kind)) return;
      seen.add(kind);
      say(o, 'frustumCulled', false);
      for (let p = o; p && p !== scene; p = p.parent) say(p, 'visible', true);
    });
    return () => { while (undo.length) undo.pop()(); };
  }

  /** Two frames and a look in the mirror: the second frame has the soft shadows the first one made possible. */
  function rehearse() {
    // His own little picture too, though there is no frame for it on the first screen.
    const keep = portraitRect;
    if (!keep) portraitRect = { x: 0, y: 0, w: 24, h: 24 };
    try {
      const back = oneOfEachShadow();
      try { render(); } finally { back(); }
      renderer.getDrawingBufferSize(_buf);
      mirror.render(tier === TIERS[STUDIO] ? STUDIO : level(), _buf, look ? look.out : null, false, elapsed, true);
      render();
    } finally { portraitRect = keep; }
  }

  // --------------------------------------------------------------- reset
  /** Returns the atmosphere and the camera rig to their level-0 values. */
  function reset() {
    cinePos = null;
    cineLook = null;
    setDread(0, globalState.player.pos.x, globalState.player.pos.z);
    deathCam = false;

    showAmt = 0;
    currentFov = CONFIG.camera.fov;
    appliedFov = CONFIG.camera.fov;
    camera.fov = CONFIG.camera.fov;
    camera.updateProjectionMatrix();

    globalState.camera.shake = 0;
    if (post) post.cut();
    // Snap rather than ease, so a restart doesn't fly the camera across the map.
    snapTo(globalState.player.pos);
    followShadowCamera(globalState.player.pos);
  }

  // Initial pose so the very first frame is already framed on the spawn point.
  snapTo(globalState.player.pos);
  followShadowCamera(globalState.player.pos);
  resize();
  watchViewport();

  return {
    renderer, scene, camera, sun, ambient, resize, render, reset, update, setDread, setSky, setTier,
    // --- the picture pipeline: see post.js, upscale.js and quality.js
    addMover, warm,
    /** Steps of resolution inside this level, for the governor. 1 when there is only one. */
    get scaleSteps() { return post && lens.up ? steps.length : 1; },
    /** How many pixels across the world is drawn at one of those steps. */
    scaleAcross: (i) => renderer.domElement.width * (post && lens.up ? steps[i] : 1),
    setScaleStep: (i) => { step = Math.max(0, Math.min(steps.length - 1, i | 0)); },
    /** For the suites and the comparison pictures. */
    lens: {
      get on() { return !!post; },
      get up() { return !!post && lens.up; },
      get post() { return post; },
      get scale() { return post && lens.up ? steps[step] : 1; },
      get spend() { return spend; },
      setScale(k) { steps = [k]; step = 0; },
      drop: dropLens,
    },
    /** Direction toward the sun, for anything that wants a glint. */
    sunDir: SUN_DIR,
    /** What of the world its shadow map covers: half its width, and how far ahead of you its middle lies. Read only. */
    get sunBox() { return box; },
    /** The resolved light: wetness, snow, night, fog range. Read only. */
    get look() { return look ? look.out : null; },
    get tier() { return tier; },
    get level() { return level(); },
    /** The fifth level, for a computer with power to spare. `level` says 3 then, as on any good computer. */
    get studio() { return tier === TIERS[STUDIO]; },
    /** Studio's own light, for as long as the page is open. */
    relight(l) { relit = l; setDread(globalState.dread || 0, globalState.player.pos.x, globalState.player.pos.z); },
    get relit() { return relit; },
    /** The reflection pass, and the map behind the soft shadows. Read only. */
    mirror, shade, matter: MATTER,
    /** Average brightness of each sky's own light, against which look.js's ambient is checked. */
    get skyMean() { return skyMean; },
    setPortraitSubject, setPortraitRect, PORTRAIT_LAYER,
    /**
     * Abandon the fixed heading and swing round onto the kill. Armed by
     * main.js on 'caught' and cleared by reset(), so it is structurally
     * impossible for it to be running while the game is playable.
     */
    deathCamera: () => { deathCam = true; deathSwing = null; if (post) post.cut(); },
    /**
     * Put the camera exactly here, looking exactly there, until called again
     * with nulls. Vectors are COPIED, so the caller may reuse its scratch.
     */
    setCinematic: (pos, look, fov) => {
      if (post && !!pos !== !!cinePos) post.cut();
      if (pos && look) {
        cinePos = (cinePos || new THREE.Vector3()).copy(pos);
        cineLook = (cineLook || new THREE.Vector3()).copy(look);
        cineFov = Number.isFinite(fov) && fov > 1 ? fov : 0;
        // Now, not next frame: the camera has already been placed for this one,
        // and the first frame of a cut would be seen from the wrong place.
        camera.position.copy(cinePos);
        camera.lookAt(cineLook);
        if (cineFov) { appliedFov = currentFov = camera.fov = cineFov; camera.updateProjectionMatrix(); }
      } else {
        cinePos = null;
        cineLook = null;
        cineFov = 0;
      }
    },
    isCinematic: () => !!cinePos,
    /** Metres further back than usual that the camera may stand just now, for whoever decides what is drawn. */
    stepsBack: () => (globalState.camera.show > 0 || showAmt > 1 ? SHOW_BACK : 0),
    /** A cut from one staged shot to the next. */
    cut: () => { if (post) post.cut(); },
    /** Where the chase camera stands for a hand at `p`, for a shot that has to end there. */
    chasePose: (p, pos, look) => {
      pos.set(p.x, p.y + CONFIG.camera.height, p.z + CONFIG.camera.distance);
      look.set(p.x, p.y + LOOK_HEIGHT, p.z - CONFIG.camera.lookAhead);
    },
    /**
     * Put the chase rig exactly on its target for a position, with no easing.
     * A cutscene leaves the camera forty metres down a gorge; letting the
     * normal follow-lerp crawl back from there spends the first seconds of the
     * next scene looking up at the world from underneath its own ground plane,
     * which - the plane being single-sided - is a city floating in an empty sky.
     */
    snapCamera: (pos) => { snapTo(pos || globalState.player.pos); if (post) post.cut(); },
    /** For the suites: is the camera off its fixed heading right now? */
    isDeathCamera: () => deathCam,
    /** Main-pass draw stats. See the comment on `gpu` above before trusting
     *  renderer.info directly - it holds the portrait's numbers, not these. */
    gpu,
  };
}
