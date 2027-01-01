import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { createHand, SEATED } from './hand.js';
import { waterHeight } from '../world/waves.js';
import { newGlide, walkOn, skateOn, iceGrip } from '../core/glide.js';      // [ice]

/**
 * EMEEM - the player controller.
 *
 * The player is a kinematic AABB, not a rigid body: half-extent
 * CONFIG.player.radius in X/Z, CONFIG.player.height tall, with state.player.pos
 * at the FEET. Physics runs at a fixed 120Hz from main.js so a frame hitch can
 * never change how a jump feels or tunnel us through a wall; everything
 * cosmetic (facing, pinch, the hand puppet's own animation) runs on the
 * variable frame delta.
 *
 * Collision is resolved one axis at a time - X, then Z, then Y. That ordering
 * is the whole trick behind sliding along a wall instead of sticking to it: a
 * blocked X move only kills X velocity, so the Z component survives and you
 * keep moving along the face.
 *
 * The camera has a FIXED heading (behind the player on +Z, looking toward -Z),
 * so D-pad input maps straight onto world axes with no camera-relative
 * rotation: input.z = +1 ("up the screen") means -Z in world space.
 */

const TAU = Math.PI * 2;

/**
 * Skin width used to shrink collision query boxes.
 *
 * Vertically: while resolving X/Z we lift the box bottom by SKIN so the very
 * box we are standing ON (whose top is exactly at our feet) is not reported as
 * a horizontal blocker - otherwise standing on a platform would shove you off
 * it sideways.
 * Horizontally: while resolving Y we inset X/Z by SKIN so a wall we are flush
 * against is not mistaken for a floor or a ceiling.
 */
const SKIN = 0.02;

/** Extra separation left after a push-out so we are not exactly touching. */
const EPS = 0.0015;

/**
 * Free step-up height. The world's lowest designed platforms are 0.45m and the
 * jump apex is ~1.47m, so this deliberately sits below 0.45: it exists to stop
 * us snagging on future low geometry, never to trivialise a platform.
 */
const STEP_HEIGHT = 0.35;

/** How far above a collider's top we still count a descent as "landing on it". */
const LAND_TOL = 0.06;

/** Below this horizontal speed we hold the previous facing instead of snapping. */
const YAW_MIN_SPEED = 0.4;

/**
 * Which way the hand puppet is modelled. true = its fingers point down its own
 * -Z, which is Three's forward (what lookAt orients) and means yaw 0 already
 * faces away from the fixed chase camera. If the hand ever ships pointing at
 * the camera instead, this single flag is the fix - nothing else changes.
 */
const HAND_FACES_NEG_Z = true;

/**
 * Resting closure of the claw while nothing is within reach. Not fully open:
 * a hand that runs around with its fingers splayed all game has nowhere to go
 * when it actually reaches for something.
 */
const CLAW_NEUTRAL = 0.30;

/**
 * How far the hand turns toward an emeem it is reaching for, as a fraction of
 * the angle between its heading and the emeem. Kept low deliberately - the
 * hand should glance toward the catch, not stop running to face it.
 */
const REACH_YAW_BIAS = 0.45;

/**
 * Hard cap on that glance, radians. Without it an emeem 90 degrees off the
 * travel line swings the hand ~40 degrees while it is still running forward,
 * and the character reads as sprinting sideways. A glance is a glance.
 */
const REACH_YAW_MAX = 0.30;

/**
 * Distance at which the reach is considered FULL, as a multiple of
 * emeem.pickupRadius. Ramping all the way down to pickupRadius itself means the
 * target only hits 1.0 at the instant the emeem is taken, so the damped value
 * never catches up and the deepest pincer pose never appears in play - measured
 * at ~0.83 of full reach across eight real pickups. Completing the ramp a
 * couple of pickup-radii out gives the pose time to actually arrive.
 */
const REACH_FULL_AT = 2.2;

/**
 * Metres in front of the hand's origin that the pincer sits. Shortened along
 * with the thumb: a real thumb only reaches about half a palm-length past the
 * knuckles, so the meeting point of the two tips moved back with it.
 */
const GRAB_FORWARD = 0.46;

/**
 * Sign of the puppet's local forward axis on Z, derived from HAND_FACES_NEG_Z so
 * flipping that one flag really does move everything - including the grab point
 * emeem.js magnets toward, which would otherwise stay pinned behind the hand.
 */
const FWD_Z = HAND_FACES_NEG_Z ? -1 : 1;

/** Landings harder than this shake the camera. A jump apex lands at 8.4 m/s. */
const LAND_SHAKE_SPEED = 12;

// Module-scope scratch. There is exactly one player, and these are only ever
// live inside a single synchronous call, so sharing them costs nothing and
// keeps the 120Hz step allocation-free.
const _min = new THREE.Vector3();
const _max = new THREE.Vector3();
const _stepMin = new THREE.Vector3();
const _stepMax = new THREE.Vector3();
const _hits = [];
const _stepHits = [];

/** Clamp to 0..1. */
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Frame-rate independent exponential damping toward a target.
 * `1 - e^(-rate*dt)` is the correct blend factor for "approach with a time
 * constant of 1/rate seconds"; a raw `rate * dt` lerp changes feel with the
 * frame rate and overshoots past dt = 1/rate.
 */
function dampTo(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/** Wraps an angle into -PI..PI so turning always takes the shortest path. */
function wrapPi(a) {
  let x = (a + Math.PI) % TAU;
  if (x < 0) x += TAU;
  return x - Math.PI;
}

/**
 * @param {object} ctx game context - { THREE, CONFIG, state, bus, scene, ... }
 * @returns {{object3D: THREE.Object3D, fixedUpdate: Function, update: Function,
 *            reset: Function}}
 */
export function createPlayer(ctx) {
  const state = ctx.state;
  const bus = ctx.bus;
  const P = CONFIG.player;
  const WATER_SPEED_MUL = Number.isFinite(CONFIG.world.waterSpeedMul)
    ? CONFIG.world.waterSpeedMul : 0.25;
  const R = P.radius;
  const H = P.height;

  // ------------------------------------------------------------------- rig
  // ctx.world / ctx.audio are still null here, so nothing below may touch them
  // until update()/fixedUpdate().
  const hand = createHand(ctx.THREE || THREE, ctx.CONFIG || CONFIG, ctx.assets);
  const group = (hand && hand.group) || new THREE.Group();
  group.name = 'player';
  const handHasUpdate = !!(hand && typeof hand.update === 'function');
  const handHasPinch = !!(hand && typeof hand.setPinch === 'function');
  const handHasReach = !!(hand && typeof hand.setReach === 'function');
  if (ctx.scene) ctx.scene.add(group);

  // Reused every frame - hand.update() must not keep a reference to it.
  const handOpts = { speed: 0, grounded: false, dread: 0, time: 0, boat: 0, car: 0, wheel: 0, skates: 0, push: 0, edge: 0, stop: 0, slip: 0 };

  // ---------------------------------------------------------------- timers
  let coyote = 0;        // >0 = a jump is still legal after walking off an edge
  let jumpBuf = 0;       // >0 = a press is waiting for us to touch down
  let prevJumpHeld = false;
  let prevGrounded = false;
  // Always-advancing cosmetic clock: state.time freezes outside 'playing', but
  // the hand should still idle-breathe on the start and game-over screens.
  let clock = 0;
  // Seconds left of the post-catch clamp. While this is running the claw is
  // driven shut; when it expires the claw relaxes back toward neutral.
  let grabHold = 0;
  // Current reach glance, radians, held separately from p.yaw so it stays a
  // bounded offset on the facing rather than accumulating into it.
  let glance = 0;
  let across = 0;          // [ice] turned sideways to brake on the blades, radians

  // Working copies for the collision helpers, so they can mutate position and
  // velocity without out-params or per-step object churn.
  let wx = 0;
  let wy = 0;
  let wz = 0;
  let wvx = 0;
  let wvy = 0;
  let wvz = 0;
  let wGrounded = false;
  let wSupport = 0;

  /**
   * Publishes where the pincer is, for emeem.js to magnet toward. The puppet's
   * local forward is FWD_Z on its own Z, and rotating (0, 0, FWD_Z) by `yaw`
   * about Y gives (FWD_Z * sin, 0, FWD_Z * cos).
   * @param {number} yaw the facing actually being rendered this frame
   */
  function writeGrabPoint(yaw) {
    const p = state.player;
    p.grabPoint.set(
      p.pos.x + FWD_Z * Math.sin(yaw) * GRAB_FORWARD,
      // Rise with the reach. The hand lifts its whole body into the pincer, so
      // a grab point pinned at emeem.hoverY sits ~0.6m BELOW the tips that are
      // closing: every emeem was magneted to a point under the palm and then
      // crushed out of existence there rather than in the claw.
      p.pos.y + CONFIG.emeem.hoverY +
        (CONFIG.player.pinchHeight - CONFIG.emeem.hoverY) * p.reach,
      p.pos.z + FWD_Z * Math.cos(yaw) * GRAB_FORWARD,
    );
  }

  // ------------------------------------------------------------- collision

  /** Query box for horizontal resolution: full X/Z, vertically inset by SKIN. */
  function fillHorizontalBox() {
    _min.set(wx - R, wy + SKIN, wz - R);
    _max.set(wx + R, wy + H - SKIN, wz + R);
  }

  /**
   * Tries to climb onto everything currently overlapping us. Only succeeds if
   * the rise is small AND the raised box is completely clear, so we never pop
   * up inside geometry.
   */
  function tryStepUp(world, hits) {
    let top = -Infinity;
    for (let i = 0; i < hits.length; i++) {
      if (hits[i].max.y > top) top = hits[i].max.y;
    }
    const rise = top - wy;
    if (!(rise > 1e-4) || rise > STEP_HEIGHT) return false;

    _stepMin.set(wx - R, top + SKIN, wz - R);
    _stepMax.set(wx + R, top + H - SKIN, wz + R);
    if (world.queryAABB(_stepMin, _stepMax, _stepHits).length > 0) return false;

    wy = top;
    if (wvy < 0) wvy = 0;
    wGrounded = true;
    if (top > wSupport) wSupport = top;
    return true;
  }

  /**
   * Resolves one horizontal axis after it has already been integrated.
   * @param {object} world ctx.world
   * @param {boolean} isX true for X, false for Z
   * @param {number} delta the movement just applied on this axis
   * @param {boolean} allowStep whether a step-up is legal right now
   */
  function resolveHorizontal(world, isX, delta, allowStep) {
    fillHorizontalBox();
    const hits = world.queryAABB(_min, _max, _hits);
    if (hits.length === 0) return;

    if (allowStep && tryStepUp(world, hits)) return;

    if (delta > 0) {
      // Moving +: stop at the nearest near-face among everything we hit.
      let lim = Infinity;
      for (let i = 0; i < hits.length; i++) {
        const c = hits[i];
        const face = (isX ? c.min.x : c.min.z) - R - EPS;
        if (face < lim) lim = face;
      }
      if (isX) { if (wx > lim) { wx = lim; if (wvx > 0) wvx = 0; } }
      else if (wz > lim) { wz = lim; if (wvz > 0) wvz = 0; }
    } else if (delta < 0) {
      let lim = -Infinity;
      for (let i = 0; i < hits.length; i++) {
        const c = hits[i];
        const face = (isX ? c.max.x : c.max.z) + R + EPS;
        if (face > lim) lim = face;
      }
      if (isX) { if (wx < lim) { wx = lim; if (wvx < 0) wvx = 0; } }
      else if (wz < lim) { wz = lim; if (wvz < 0) wvz = 0; }
    } else {
      // No motion on this axis but we are overlapping anyway - we were spawned
      // inside a box, or a chunk streamed in around us. Push out along the
      // shortest escape so the player can never be sealed in.
      for (let i = 0; i < hits.length; i++) {
        const c = hits[i];
        const p = isX ? wx : wz;
        const outPos = (isX ? c.max.x : c.max.z) + R + EPS - p; // move + to clear
        const outNeg = p - ((isX ? c.min.x : c.min.z) - R - EPS); // move - to clear
        const push = outPos < outNeg ? outPos : -outNeg;
        if (isX) wx += push; else wz += push;
      }
    }
  }

  /**
   * Resolves the vertical axis after it has been integrated.
   * @param {object} world ctx.world
   * @param {number} prevY feet height before this step's vertical move
   */
  function resolveVertical(world, prevY) {
    _min.set(wx - R + SKIN, wy, wz - R + SKIN);
    _max.set(wx + R - SKIN, wy + H, wz + R - SKIN);
    const hits = world.queryAABB(_min, _max, _hits);
    if (hits.length === 0) return;

    if (wvy <= 0) {
      // Falling: land on the highest top we were legitimately above.
      let top = -Infinity;
      for (let i = 0; i < hits.length; i++) {
        const t = hits[i].max.y;
        if (prevY >= t - LAND_TOL && t > top) top = t;
      }
      if (top === -Infinity) {
        // Already buried in something. Pop to the top if that is a short hop;
        // deeper burial is left to the horizontal push-out, which will squeeze
        // us out of the side of the box instead of launching us over it.
        let deep = -Infinity;
        for (let i = 0; i < hits.length; i++) {
          if (hits[i].max.y > deep) deep = hits[i].max.y;
        }
        if (deep - wy > 0 && deep - wy <= H * 0.75) top = deep;
      }
      if (top > -Infinity) {
        wy = top;
        wvy = 0;
        wGrounded = true;
        if (top > wSupport) wSupport = top;
      }
    } else {
      // Rising: bump our head on the lowest underside we were legitimately below.
      let bottom = Infinity;
      for (let i = 0; i < hits.length; i++) {
        const b = hits[i].min.y;
        if (prevY + H <= b + LAND_TOL && b < bottom) bottom = b;
      }
      if (bottom < Infinity) {
        wy = bottom - H - EPS;
        wvy = 0;
      }
    }
  }

  // ----------------------------------------------------------------- [ice]
  const ICE = CONFIG.ice;
  const _glide = newGlide();
  let skid = 0;             // just off the ice, and still faster than you can run
  /** The velocity for this step on a frozen lake, or running out on the shore of it. */
  function onIce(ice, dt, dx, dz, push, feet) {
    const p = state.player;
    const boost = state.power.boostT > 0 ? CONFIG.pickups.boots.speedMul : 1;
    const mul = state.hazards.playerMul * boost;
    const run = P.walkSpeed * mul * (1 - P.reachSlowdown * p.reach * (1 - ice));
    if (!feet) {
      // A hop keeps the way you have, and is no brake.
      if (!push) return;
      const top = Math.max(run, Math.hypot(wvx, wvz));
      walkOn(ICE, 0, ICE.air, wvx, wvz, dx * top, dz * top, true, dt, _glide);
    } else if (ice <= 0) {
      walkOn(ICE, 0, ICE.landing, wvx, wvz, dx * run, dz * run, true, dt, _glide);
    } else if (p.skates > 0.5) {
      skateOn(ICE, wvx, wvz, dx, dz, Math.min(13.5, ICE.skate.speed * mul), dt, _glide);
      p.edge = _glide.edge; p.stop = _glide.stop;
    } else walkOn(ICE, ice, P.accel, wvx, wvz, dx * run, dz * run, push, dt, _glide);
    wvx = _glide.x; wvz = _glide.z;
  }

  // ------------------------------------------------------------- physics
  /**
   * Fixed-step physics. Called at 120Hz while state.phase === 'playing'.
   * @param {number} dtFixed fixed timestep in seconds
   * @param {object} c the game context
   */
  function fixedUpdate(dtFixed, c) {
    // ABOARD. The boat owns x/z; skip gravity, collision and the ground clamp
    // entirely rather than fighting them. y stays at ground level so the camera
    // does not jolt and every height-based check downstream is untouched - the
    // hand is lifted visually in update(), not physically.
    //
    // grounded stays TRUE deliberately: jump needs coyote time, coyote only
    // refreshes from grounded, and JUMP is how you get off the boat. Force it
    // false and disembarking becomes impossible.
    // [cars] The same, but a car is stepped from in here: driving is physics, and
    // physics runs at 120 Hz. The press that lets you out must not also be read
    // as the first jump of being on foot, so the button is remembered as held.
    const atWheel = state.player.car;
    if ((ctx.cars && ctx.cars.step(dtFixed)) || atWheel) {
      prevJumpHeld = state.input.jump === true;
      coyote = 0;
      jumpBuf = 0;
      prevGrounded = true;
      return;
    }
    if (state.player.boat) {
      const p = state.player;
      p.vel.set(0, 0, 0);
      p.grounded = true;
      p.pos.y = CONFIG.world.groundY;
      return;
    }
    const world = (c && c.world) || ctx.world;
    const p = state.player;
    const inp = state.input;
    if (!(dtFixed > 0)) return;
    const dt = dtFixed;

    // -- desired direction ------------------------------------------------
    // Fixed camera heading: input maps straight onto world axes, and "forward"
    // (input.z = +1) is -Z.
    let dx = inp.x || 0;
    let dz = -(inp.z || 0);
    const inLen = Math.hypot(dx, dz);
    if (inLen > 1) { dx /= inLen; dz /= inLen; } // diagonals must not be faster
    const wantMove = inLen > 1e-3;

    const grounded0 = p.grounded;

    wx = p.pos.x; wy = p.pos.y; wz = p.pos.z;
    wvx = p.vel.x; wvy = p.vel.y; wvz = p.vel.z;
    wGrounded = false;
    // Highest surface found under our feet this step; -Infinity until something
    // (a box top, a step-up, or the ground plane) claims it.
    wSupport = -Infinity;

    // -- horizontal acceleration -----------------------------------------
    // [ice] On a frozen lake you only change the speed you have: core/glide.js.
    const ice = world && world.iceAt ? iceGrip(world.iceAt(wx, wz)) : 0;
    p.ice = ice;
    if (ice > 0) skid = 0.9;
    else if (skid > 0) skid -= dt;
    p.edge = p.stop = 0;
    if (ice > 0 || (skid > 0 && wantMove && grounded0 && Math.hypot(wvx, wvz) > P.walkSpeed + 0.1)) {
      p.wet = 0;
      onIce(ice, dt, dx, dz, wantMove, grounded0);
    } else if (wantMove) {
      // Accelerate toward the target velocity at a capped rate; air control
      // trims how much authority you keep once your feet leave the ground.
      const accel = P.accel * (grounded0 ? 1 : P.airControl);
      // Slow as the hand commits to a grab. This is what gives the reach time
      // to play out without widening the trigger radius, and it makes taking an
      // emeem cost real ground on the Protector rather than being free.
      // WADING. Water costs speed and nothing else - no buoyancy, no swimming
      // pose, no vertical anything. The ground never moves, so the hand simply
      // walks along the bottom, slowly, with the surface across its wrists.
      //
      // It is meant to be lethal. At waterSpeedMul 0.25 a wader makes 1.80 m/s
      // against a Protector swimming at 3.31 m/s even at the LOWEST tier and
      // 6.62 at the top, so walking into deep water is a decision to be caught.
      // That is what makes the canoe worth finding. The slow scales with depth,
      // so the shallows you cross to reach a mooring cost almost nothing.
      // CONFIG.world, not CONFIG.player - wetness is a property of the world,
      // and reading it off the wrong block returned undefined, which made
      // `1 - wet * (1 - undefined)` evaluate to NaN even on dry land, because
      // 0 * NaN is NaN. The player simply stopped moving anywhere. The fallback
      // is here so a missing key can never do that again.
      const wet = (world && world.waterAt) ? world.waterAt(wx, wz) : 0;
      const wetMul = wet > 0 ? 1 - wet * (1 - WATER_SPEED_MUL) : 1;
      state.player.wet = wet;
      // [pickups/hazards] The ground slows are a MINIMUM, never a product: mud
      // at the edge of a lake is as slow as the worse of the two, not 60% of
      // it. Sprint boots then lift whatever is left, so they still help you out
      // of a thorn patch.
      const groundMul = Math.min(wetMul, state.hazards.playerMul);
      const boostMul = state.power.boostT > 0 ? CONFIG.pickups.boots.speedMul : 1;
      const reachSpeed = P.walkSpeed * groundMul * boostMul
        * (1 - P.reachSlowdown * state.player.reach);
      const ddx = dx * reachSpeed - wvx;
      const ddz = dz * reachSpeed - wvz;
      const need = Math.hypot(ddx, ddz);
      if (need > 1e-6) {
        const maxStep = accel * dt;
        const k = need > maxStep ? maxStep / need : 1;
        wvx += ddx * k;
        wvz += ddz * k;
      }
    } else if (grounded0) {
      // Hands off, feet down: exponential friction. Frame-rate independent,
      // and airborne momentum is deliberately left untouched.
      const damp = Math.exp(-P.friction * dt);
      wvx *= damp;
      wvz *= damp;
      if (Math.abs(wvx) < 0.01) wvx = 0;
      if (Math.abs(wvz) < 0.01) wvz = 0;
    }

    // -- gravity -----------------------------------------------------------
    wvy += P.gravity * dt;
    if (wvy < P.maxFallSpeed) wvy = P.maxFallSpeed;

    // -- jump, with both grace windows ------------------------------------
    // Coyote time forgives a press just after you run off a ledge; the jump
    // buffer forgives a press just before you touch down. On a touchscreen,
    // where the tap lands whenever the thumb decides, both are mandatory.
    coyote = grounded0 ? P.coyoteTime : Math.max(0, coyote - dt);

    const held = inp.jump === true;
    // jumpPressed is the intended edge flag and we own clearing it; the rising
    // edge of the held flag is a fallback so the jump still fires if a control
    // surface only reports "held".
    const pressed = inp.jumpPressed === true || (held && !prevJumpHeld);
    prevJumpHeld = held;
    inp.jumpPressed = false;

    jumpBuf = pressed ? P.jumpBuffer : Math.max(0, jumpBuf - dt);

    let jumped = false;
    if (jumpBuf > 0 && coyote > 0) {
      // max, not an assignment: a steam vent throws you up faster than a jump
      // does, and a tap on the way out of the vent must not cut that short.
      wvy = Math.max(wvy, P.jumpVelocity);
      jumpBuf = 0;
      coyote = 0;
      jumped = true;
    }

    // -- integrate + resolve, one axis at a time ---------------------------
    const startX = wx;
    const startZ = wz;
    // A step-up is a grounded move; mid-air it would look like climbing air.
    const allowStep = (grounded0 || coyote > 0) && wvy <= 0.01;

    const mvx = wvx * dt;
    wx += mvx;
    if (world) resolveHorizontal(world, true, mvx, allowStep);

    const mvz = wvz * dt;
    wz += mvz;
    if (world) resolveHorizontal(world, false, mvz, allowStep);

    const prevY = wy;
    const approachVy = wvy; // speed we are about to make contact at
    wy += wvy * dt;

    const gy = world ? world.sampleGroundY(wx, wz) : CONFIG.world.groundY;
    if (world) resolveVertical(world, prevY);

    // Walking down a dune: stay on it. Gravity alone would leave the hand a
    // hair above the slope on most steps, never quite on the ground.
    if (grounded0 && !jumped && !wGrounded && wvy <= 0 && wy > gy && wy - gy < 0.1) wy = gy;

    // The ground plane itself is not a collider, so clamp to it last.
    if (wy <= gy) {
      wy = gy;
      if (wvy < 0) wvy = 0;
      wGrounded = true;
      if (gy > wSupport) wSupport = gy;
    }
    if (!Number.isFinite(wSupport)) wSupport = gy; // airborne: report the terrain

    // Paranoia: one NaN anywhere would poison pos, the camera and the world
    // streamer for the rest of the run. Recover to the spawn point instead.
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) {
      wx = 0; wy = gy + P.spawnHeight; wz = 0;
      wvx = 0; wvy = 0; wvz = 0;
      wGrounded = false;
    }

    // -- publish ------------------------------------------------------------
    p.pos.set(wx, wy, wz);
    p.vel.set(wvx, wvy, wvz);
    p.grounded = wGrounded;
    p.groundY = wSupport; // height of the surface actually under our feet
    p.distanceRun += Math.hypot(wx - startX, wz - startZ);

    // -- events (rare, so cloning the position is fine) --------------------
    if (jumped && bus) bus.emit('jump', { position: p.pos.clone() });

    if (wGrounded && !prevGrounded) {
      const impact = approachVy < 0 ? -approachVy : 0;
      if (bus) {
        bus.emit('land', { position: p.pos.clone(), impact });
        if (impact > LAND_SHAKE_SPEED) {
          // Only genuinely heavy drops rattle the camera.
          const amt = Math.min(0.45, (impact - LAND_SHAKE_SPEED) / 26);
          bus.emit('shake', { amount: amt });
        }
      }
    }
    prevGrounded = wGrounded;
  }

  // -------------------------------------------------------------- visuals
  /**
   * Cosmetics only, on the variable frame delta. Called every frame, including
   * on the menu and game-over screens.
   * @param {number} dt frame delta in seconds
   * @param {object} c the game context
   */
  function update(dt, c) {
    const p = state.player;
    const step = dt > 0 ? dt : 0;
    clock += step;

    const speed = Math.hypot(p.vel.x, p.vel.z);
    // [cars] At the wheel it faces where the car does, and car.js says where that is.
    const seat = p.car && ctx.cars ? ctx.cars.seat : null;
    // [ice] On foot out there it faces where it WANTS to go and slides where it must;
    // letting go, it glides on the way it stands. On skates it faces where it goes.
    const live = state.phase === 'playing';
    const wish = live ? Math.min(1, Math.hypot(state.input.x, state.input.z)) : 0;
    const scrabble = p.ice * (1 - p.skates) * (seat ? 0 : 1);
    const byWish = scrabble > 0.5;
    if ((byWish ? wish > 0.1 : speed > YAW_MIN_SPEED) && !seat) {
      // Yaw that points the model's forward axis along the velocity. Damp
      // along the SHORTEST path or it unwinds the long way at the +/-PI seam.
      const ax = byWish ? state.input.x : p.vel.x;
      const az = byWish ? -state.input.z : p.vel.z;      // +1 is up the screen, which is -Z
      const target = HAND_FACES_NEG_Z
        ? Math.atan2(-ax, -az)
        : Math.atan2(ax, az);
      const diff = wrapPi(target - p.yaw);
      p.yaw = wrapPi(p.yaw + diff * (1 - Math.exp(-P.turnLerp * step)));
    }
    // Below the threshold we simply hold the last yaw: snapping to 0 whenever
    // you stop would spin the hand on every step you take.

    // ------------------------------------------------------- reach and grab
    // The catch is a two-beat animation and both beats matter:
    //   1. REACH  - as an emeem comes inside reachRadius the claw spreads open,
    //               wider the closer it gets. This is the anticipation; without
    //               it emeems just silently evaporate as you run past them.
    //   2. GRAB   - the pickup fires, the claw slams shut, holds a moment, then
    //               relaxes. Snap is ~5x faster than the open, because a grab
    //               that closes as slowly as it opens reads as a yawn.
    const EM = CONFIG.emeem;
    let reachTarget = 0;
    // Reaching costs speed, so only reach for what is not already behind you:
    // running away through a field of sweets must not feel like running in mud.
    const passed = p.hasNearestEmeem && speed > 2
      && (p.nearestEmeem.x - p.pos.x) * p.vel.x + (p.nearestEmeem.z - p.pos.z) * p.vel.z < -0.3 * speed;
    if (p.hasNearestEmeem && !passed && Number.isFinite(p.nearestEmeemDist)) {
      const fullAt = EM.pickupRadius * REACH_FULL_AT;
      const span = Math.max(0.001, EM.reachRadius - fullAt);
      reachTarget = clamp01((EM.reachRadius - p.nearestEmeemDist) / span);
    }
    if (seat) reachTarget = 0;             // both hands on the wheel, so to speak
    p.reach = dampTo(p.reach, reachTarget, P.reachOpenRate, step);
    if (p.reach < 0.001) p.reach = 0;

    if (grabHold > 0) {
      grabHold -= step;
      p.pinch = dampTo(p.pinch, 1, P.pinchSnapRate, step);
    } else {
      p.pinch = dampTo(p.pinch, 0, P.pinchReleaseRate, step);
      if (p.pinch < 0.002) p.pinch = 0;
    }

    // Glance toward the emeem being reached for, so the claw arrives pointing
    // at it rather than catching it out of the side of the hand.
    //
    // This is a DISPLAY offset layered on top of p.yaw, never folded back into
    // it. Writing it into p.yaw made the offset compound every frame: the cap
    // then limited the per-frame STEP rather than the pose, and the equilibrium
    // between it and the turnLerp damping moved with the frame rate. Measured
    // against an emeem held 90 degrees off the travel line, the hand swung 46 /
    // 72 / 79 degrees at 30 / 60 / 120 fps - i.e. it stopped facing where it was
    // running and turned to face the emeem, which is exactly what REACH_YAW_MAX
    // exists to prevent. Held as an offset the cap means what it says.
    let glanceTarget = 0;
    if (p.reach > 0.01 && p.hasNearestEmeem) {
      const gdx = p.nearestEmeem.x - p.pos.x;
      const gdz = p.nearestEmeem.z - p.pos.z;
      if (gdx * gdx + gdz * gdz > 1e-4) {
        const toEmeem = HAND_FACES_NEG_Z ? Math.atan2(-gdx, -gdz) : Math.atan2(gdx, gdz);
        glanceTarget = wrapPi(toEmeem - p.yaw) * REACH_YAW_BIAS * p.reach;
        if (glanceTarget > REACH_YAW_MAX) glanceTarget = REACH_YAW_MAX;
        else if (glanceTarget < -REACH_YAW_MAX) glanceTarget = -REACH_YAW_MAX;
      }
    }
    // Damped so the glance eases back out instead of snapping the hand straight
    // the instant the emeem is taken and hasNearestEmeem drops to false.
    glance = dampTo(glance, glanceTarget, P.turnLerp, step);
    if (glance < 1e-4 && glance > -1e-4) glance = 0;
    across = dampTo(across, p.stop * p.skates * 1.2, 13, step);
    if (across < 0.002) across = 0;
    const faceYaw = wrapPi(p.yaw + glance * (1 - p.skates) + across);

    writeGrabPoint(faceYaw);

    group.position.copy(p.pos);
    // [hazards] Quicksand sinks the PICTURE of the hand, never its position:
    // the ground is flat for every system in the game and stays that way.
    group.position.y -= state.hazards.sink * CONFIG.hazards.quicksand.depth;
    group.rotation.set(0, faceYaw, 0);
    afloat(step, faceYaw);
    group.scale.setScalar(seat ? SEATED : 1);
    if (seat) {
      group.position.copy(seat.position);
      group.quaternion.copy(seat.quaternion);
      // Sweets are drawn in over the screen, to where the fingers are.
      p.grabPoint.set(p.pos.x - Math.sin(p.yaw) * 0.5, p.pos.y + 0.95, p.pos.z - Math.cos(p.yaw) * 0.5);
    }
    // [falls] Tipping over the edge, thrown out, and lying on the sand: for as
    // long as that lasts the scene says which way up it is.
    const tossed = ctx.falls ? ctx.falls.pose() : null;
    if (tossed) { group.position.copy(tossed.position); group.quaternion.copy(tossed.quaternion); }
    if (!!seat !== aboard) hopFrom(!!seat);
    hop(step);

    // Neutral relaxes toward wide open as the reach builds; the grab overrides
    // it outright, so a catch always closes no matter where the reach was.
    // Two separate signals to the puppet: setReach drops it into the
    // pincer-down posture, setPinch opens or shuts that pincer.
    if (handHasReach) hand.setReach(p.reach);
    if (handHasPinch) hand.setPinch(Math.max(CLAW_NEUTRAL * (1 - p.reach), p.pinch));

    if (handHasUpdate) {
      // Zero the gait once the run is over. main.js stops calling fixedUpdate
      // when the phase leaves 'playing', so state.player.vel stays frozen at
      // whatever it was - 7.2 m/s for a running death - and the hand sprinted
      // on the spot under the game-over card while the Protector standing over
      // it correctly settled into an idle.
      // [ice] Its feet do what it wants, not what it gets: running on the spot to get
      // going, and next to still while it only glides.
      handOpts.speed = live && !seat ? speed + (wish * P.walkSpeed * 1.1 - speed) * scrabble : 0;
      handOpts.skates = p.skates;
      handOpts.push = wish * clamp01(1.25 - speed / (CONFIG.ice.skate.speed * 1.35));
      handOpts.edge = p.edge;
      handOpts.stop = p.stop;
      handOpts.slip = live ? scrabble * clamp01((Math.hypot(state.input.x * P.walkSpeed - p.vel.x, state.input.z * P.walkSpeed + p.vel.z) - 1.5) / 5) * (wish > 0.1 ? 1 : 0.35) : 0;
      handOpts.grounded = p.grounded;
      handOpts.dread = state.dread;
      handOpts.time = clock;
      handOpts.boat = state.player.boat;
      handOpts.car = seat ? 1 : 0;
      handOpts.wheel = seat ? seat.wheel : 0;
      hand.update(step, handOpts);
      wearLook();
    }
  }

  /**
   * ON THE WATER. Only ever the picture of it: for the rules you are on the ground.
   * Aboard you sit in the boat, whichever way it leans. Without one you swim, as
   * deep as your wrist, and the waves carry you up and let you down again.
   */
  const DEEP = 0.27;
  let swimY = 0;
  let sitYaw = 0, seated = false;
  const _yaw = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  function afloat(step, faceYaw) {
    const p = state.player;
    const boat = p.boat && ctx.boats ? ctx.boats.seat : null;
    if (boat) {
      group.position.copy(boat.position);
      // You sit facing her bow, and swing round to it as you climb in.
      if (!seated) { seated = true; sitYaw = wrapPi(faceYaw - boat.rotation.y); }
      sitYaw = dampTo(sitYaw, 0, 6, step);
      // And that is how you get out again: still facing the way she was going.
      p.yaw = wrapPi(boat.rotation.y + sitYaw);
      group.quaternion.copy(boat.quaternion).multiply(_yaw.setFromAxisAngle(UP, sitYaw));
      swimY = 0;
      return;
    }
    seated = false;
    const wet = ctx.world && p.pos.y < 0.5 ? ctx.world.waterAt(p.pos.x, p.pos.z) : 0;
    const want = wet > 0 ? Math.max(0, waterHeight(p.pos.x, p.pos.z) - DEEP * Math.min(1, wet * 1.6)) : 0;
    swimY = Math.abs(want - swimY) > 1 ? want : dampTo(swimY, want, 9, step);
    if (swimY > 0.0005) group.position.y += swimY;
  }

  /**
   * The hand you have chosen, from the ones your stars have unlocked. The
   * roughness multiplies a picture that averages a half - hence the doubling.
   */
  function wearLook() {
    const c = state.cosmetic;
    const m = hand.skin && hand.skin.mesh && hand.skin.mesh.material;
    if (!m || !c || m.userData.look === c.id) return;
    m.userData.look = c.id;
    m.color.setHex(c.tint);
    m.emissive.setHex(0xffe0cc).multiply(m.color);
    m.roughness = c.roughness == null ? 1 : c.roughness * 2;
    m.metalness = c.metal || 0;
    if (m.userData.stone) m.userData.stone.value = c.stone || 0;
  }

  /**
   * [cars] IN AND OUT OVER THE DOOR. The rules move you in one step, and seen in
   * one step a hand three metres away is gone and a smaller one is at the wheel.
   * So for a third of a second the PICTURE vaults from where it was drawn last
   * to where it belongs now, wherever that has got to. Nothing else waits for it.
   */
  const HOP = 0.30;
  const _from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1 };
  const _to = new THREE.Quaternion();
  const drawn = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1 };
  let aboard = false;
  let hopT = 0;
  function hopFrom(now) {
    aboard = now;
    _from.p.copy(drawn.p); _from.q.copy(drawn.q); _from.s = drawn.s;
    // Lifted out by him, or put down in another street: that is no vault.
    hopT = state.phase === 'playing' && drawn.p.distanceTo(group.position) < 5 ? HOP : 0;
  }
  function hop(step) {
    if (hopT > 0) {
      hopT -= step;
      const u = Math.max(0, Math.min(1, 1 - hopT / HOP));
      const k = u * u * (3 - 2 * u);
      group.position.lerpVectors(_from.p, group.position, k);
      group.position.y += Math.sin(u * Math.PI) * 0.55;
      _to.copy(group.quaternion);
      group.quaternion.copy(_from.q).slerp(_to, k);
      group.scale.setScalar(_from.s + (group.scale.x - _from.s) * k);
    }
    drawn.p.copy(group.position); drawn.q.copy(group.quaternion); drawn.s = group.scale.x;
  }

  // ---------------------------------------------------------------- reset
  function reset() {
    const world = ctx.world;
    const p = state.player;
    const gy = world ? world.sampleGroundY(0, 0) : CONFIG.world.groundY;

    p.pos.set(state.spawn.x, gy + P.spawnHeight, state.spawn.z);
    p.vel.set(0, 0, 0);
    p.yaw = 0;
    p.grounded = false;
    p.groundY = gy;
    p.pinch = 0;
    p.reach = 0;
    p.distanceRun = 0;
    // emeem.js reads grabPoint before player.update() runs on the first frame of
    // a run, so seed it here rather than leaving last run's value in place.
    writeGrabPoint(0);

    state.input.jumpPressed = false;

    coyote = 0;
    jumpBuf = 0;
    // Seed from the live button so a thumb already resting on JUMP when the
    // run restarts is not read as a fresh press.
    prevJumpHeld = state.input.jump === true;
    prevGrounded = false;

    grabHold = 0;
    glance = 0;
    across = 0;
    skid = 0;
    aboard = false;
    hopT = 0;
    if (handHasReach) hand.setReach(0);
    group.position.copy(p.pos);
    group.rotation.set(0, 0, 0);
    if (handHasPinch) hand.setPinch(CLAW_NEUTRAL);
  }

  // emeem.js owns the pickup test and fires 'collect'. All we do here is start
  // the clamp; the claw drive in update() plays it out over the next frames.
  if (bus) {
    bus.on('collect', () => { grabHold = CONFIG.player.pinchHoldTime; });
    // [pickups] A power-up is taken by the same claw, so it closes on one too.
    bus.on('powerup', () => { grabHold = CONFIG.player.pinchHoldTime; });
  }

  reset();

  return { object3D: group, fixedUpdate, update, reset, hand };
}
