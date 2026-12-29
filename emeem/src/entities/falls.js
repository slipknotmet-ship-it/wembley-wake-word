/**
 * EMEEM - the waterfall at the first lake.
 *
 * WHY THIS IS A CUTSCENE AND NOT TERRAIN.
 *
 * The world is flat by construction. sampleGroundY returns a constant,
 * pushCollider hard-codes min.y = groundY, and the lake exists only because
 * water was made a horizontal SCALAR FIELD that never touches Y - see the long
 * note above LAKE_Z0 in world/biome.js for what lowering the ground would cost.
 * A waterfall is a forty-metre drop. There is no way to put one in this world.
 *
 * So it is not in the world. Going over the lip stops the simulation, hides the
 * world entirely, and shows a purpose-built diorama instead: a cliff, a curtain
 * of water, two flanking walls, mist, and a basin far below. The camera orbits
 * it in slow motion while the hand falls past. Then the set is put away, the
 * world comes back, and the player is standing thirty metres further on - in
 * the city band, because the first lake sits at a beach centre and the far
 * shore is the boundary.
 *
 * Nothing about the world moved. The player did not move in Y in any frame the
 * physics was running. Every invariant the collision system rests on is intact,
 * because for those three seconds there is no collision system.
 *
 * ONE LAKE, ONCE. It fires at lake 0 and nowhere else, and only on the first
 * crossing of a run. A set piece you see every 1152 metres is not a set piece,
 * it is a toll booth.
 */
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { createFallsSet, createCloudBank } from './fallsSet.js';
import {
  lakeIndex, lakeCentreZ, lakeCentreX, shoreWarp, LAKE_HALF_Z, waterAt, fallsLipZ,
} from '../world/biome.js';

/** Metres the hand falls. Deep enough that the far wall is out of reach. */
const DROP = 46;
/**
 * Seconds the fall takes, in WALL time - main.js applies the slow-motion scale
 * after this module has already advanced its own clock, so this is real
 * seconds and not game seconds.
 *
 * Five is a long time to hold a player still, and it is the right length
 * anyway: the shot has three beats in it - the hang at the lip, the drop past
 * the curtain, and the pull-back onto the whole waterfall - and at 3.4s the
 * first and last were a blur either side of the middle one.
 */
const FALL_TIME = 5.2;
/** Seconds the finished frame is held before control comes back. */
const SETTLE_TIME = 1.2;
/** Metres past the lip the hand is standing when it all comes back. */
const LAND_AHEAD = 30;

const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();

/**
 * @param {object} ctx
 */
export function createFalls(ctx) {
  const { state, bus } = ctx;
  const group = new THREE.Group();
  group.name = 'falls';
  group.visible = false;

  const GY = CONFIG.world.groundY;
  /**
   * Half-width of the WATER, which is much narrower than the gorge.
   *
   * A curtain spanning the whole gorge is not a waterfall, it is a dam: from
   * the thirty metres the closing shot stands back, 38m of water subtends 64
   * degrees and fills a 68-degree lens edge to edge, with nothing either side
   * to say how big it is. 14m of water inside a 38m gorge leaves rock on both
   * shoulders, and the rock is what gives the water its scale.
   */
  const FALL_HALF = 7;

  const set = createFallsSet(ctx, { DROP, FALL_HALF });
  group.add(set.group);
  // The bank lives beside the set, not inside it: it has to be visible for the
  // whole approach, and the set is hidden until you are already falling.
  const bank = createCloudBank(ctx.engine.sunDir);
  const bankGroup = bank.group;

  // ------------------------------------------------------------------ state
  /** 'off' | 'falling' | 'settling' */
  let mode = 'off';
  let t = 0;
  let usedThisRun = false;
  let lipX = 0, lipZ = 0;
  /** Everything the cutscene hid, so end() can put exactly it back. */
  const hidden = [];
  const engineScene = () => (ctx.engine && ctx.engine.scene) || ctx.scene;
  let entryYaw = 0;

  /** Where the far waterline of lake 0 sits on this column of x. */
  function lipZAt(x) {
    const cz = lakeCentreZ(0);
    return cz - (LAKE_HALF_Z + shoreWarp(x - lakeCentreX(0)));
  }

  // poseCamera is declared below this and called from it. That is fine - it is
  // a function declaration, so it is hoisted - and worth saying out loud.
  function begin() {
    const p = state.player.pos;
    mode = 'falling';
    t = 0;
    usedThisRun = true;
    lipX = p.x;
    lipZ = lipZAt(p.x);
    entryYaw = state.player.yaw || 0;

    group.position.set(lipX, GY, lipZ);
    group.visible = true;

    // EVERYTHING ELSE GOES AWAY, not just the world.
    //
    // The ground plane is opaque and single sided, so from below the gorge it
    // vanishes and leaves every tree in the district hanging in an empty sky.
    // Hiding world.group fixes the trees - and misses the emeems, the monster
    // and the boats, which are their own groups in the scene. The first version
    // of this shot had a bush and a row of prizes floating over the waterfall.
    //
    // So it hides by exclusion rather than by a list: everything at the top of
    // the scene except the diorama, the hand and the lights. A group added
    // later cannot be forgotten, because nothing has to remember it.
    hidden.length = 0;
    for (const child of engineScene().children) {
      if (child === group || child === bankGroup || child.name === 'sky') continue;
      if (child.name === 'player') continue;
      if (child.isLight || child.type === 'Object3D') continue;   // lights and their targets
      if (!child.visible) continue;
      child.visible = false;
      hidden.push(child);
    }
    state.phase = 'falling';
    state.env.scene = 'falls';
    state.player.vel.set(0, 0, 0);
    bankGroup.visible = false;
    // Pose the camera on THIS frame, not the next one. begin() used to return
    // before poseCamera ever ran, which left one frame of chase camera aimed at
    // a hand that had just been teleported onto the lip - a visible hitch at
    // the exact moment the cut is supposed to be invisible.
    poseCamera(0, 0);
    bus.emit('falls', { x: lipX, z: lipZ });
  }

  function end() {
    mode = 'off';
    state.env.scene = '';
    group.visible = false;
    for (const child of hidden) child.visible = true;
    hidden.length = 0;
    if (ctx.engine && ctx.engine.setCinematic) ctx.engine.setCinematic(null, null);

    const p = state.player.pos;
    p.set(lipX, GY, lipZ - LAND_AHEAD);
    // The city is standing before anyone lands in it, so that the landing can be
    // looked for: a clear patch, with clear air behind it for the camera.
    if (ctx.world && ctx.world.primeAround) {
      ctx.world.primeAround(p.x, p.z, state.levelIndex | 0);
      p.x = clearLanding(p.x, p.z);
    }
    state.player.vel.set(0, 0, 0);
    state.player.grounded = true;
    state.player.boat = 0;
    state.player.hull = 0;

    // The Protector went over too, and comes back up the beach behind you. Put
    // it at its spawn distance rather than calling monster.reset(), which would
    // also hand back its base speed and size and undo the whole run's ladder.
    const m = state.monster;
    m.pos.set(p.x + 3, m.pos.y, lipZ - LAND_AHEAD + CONFIG.monster.spawnDistance);
    m.vel.set(0, 0, 0);
    m.distanceToPlayer = CONFIG.monster.spawnDistance;
    m.proximity = 0;

    // Snap the chase rig onto its target before anything is drawn. Easing back
    // from the bottom of the gorge would spend the first second of the city
    // below its own ground plane, looking up at nothing.
    if (ctx.engine && ctx.engine.snapCamera) ctx.engine.snapCamera(p);

    state.phase = 'playing';
    bus.emit('shake', { amount: 0.9 });
    bus.emit('land', { hard: true });
  }

  const _lMin = new THREE.Vector3();
  const _lMax = new THREE.Vector3();
  const _lHits = [];
  function clearLanding(x, z) {
    for (let i = 0; i <= 40; i++) {
      const at = x + (i % 2 ? 1 : -1) * Math.ceil(i / 2);
      _lMin.set(at - 1.1, GY + 0.05, z - 3);
      _lMax.set(at + 1.1, GY + 3.4, z + 6.2);
      if (ctx.world.queryAABB(_lMin, _lMax, _lHits).length === 0) return at;
    }
    return x;
  }

  /**
   * The camera path.
   *
   * It starts where the chase camera already is - behind and above - so the
   * cut is not a cut, and swings a hundred and ten degrees round to the side
   * over the fall, pulling back and dropping as it goes. The look target rides
   * DOWN the curtain rather than following the hand exactly, so the frame keeps
   * the whole drop in it instead of tracking one small thing.
   */
  let cineFov = 62;

  function poseCamera(u, py) {
    const ease = u * u * (3 - 2 * u);          // smoothstep: no snap at either end
    // A CUT, then a move. Three versions tried to EASE out of the chase
    // camera's own pose, and all three opened on a soup of pale triangles -
    // because from behind and above the lip, the curtain is edge-on, the river
    // is a grazing translucent sheet, and the basin is another one behind it.
    // The set is built to be seen from below and to one side; there is no path
    // from the chase pose to that which passes through a good frame.
    //
    // So it cuts. The shot opens already over the edge, level with the top of
    // the curtain and fourteen metres to one side, looking slightly UP at the
    // water coming over - which is the whole reason to have a waterfall - and
    // then sinks and pulls back with the hand until the last frame holds all
    // forty-six metres of it. Cutting to a better angle is what cutting is for.
    const camX = 14 * Math.cos(ease * Math.PI * 0.5);
    const camY = py - 6 + ease * 24;
    const camZ = -14 - ease * 30;
    _camPos.set(lipX + camX, GY + camY, lipZ + camZ);
    // THE LENS OPENS. 62 degrees at the lip is tighter than the game's own 68,
    // so the first beat is close on the hand; 82 at the bottom is wide enough
    // that the whole forty-six metres fits with the gorge either side of it.
    // Widening a lens while pulling back is the oldest trick there is and it
    // still works: the fall feels like it is getting further away from you.
    cineFov = 62 + ease * 20;
    // Aim rides DOWN the curtain rather than tracking the hand exactly, so the
    // frame keeps the fall in it instead of chasing one small thing.
    // The aim rides down the curtain rather than tracking the hand exactly, so
    // the frame keeps the waterfall in it instead of chasing one small thing.
    // It starts just under the lip, which puts the hand near the top of frame
    // with the drop opening below it.
    const aimY = py * (1 - 0.55 * ease) - 4.0 - ease * 6.0;
    _camLook.set(lipX, GY + aimY, lipZ - 1.5);
    if (ctx.engine && ctx.engine.setCinematic) ctx.engine.setCinematic(_camPos, _camLook, cineFov);
  }

  /**
   * The bank sits at the lip and is shown for the whole approach - from the far
   * side of the lake, across it, and up to the moment you go over. It is hidden
   * once the fall starts (the cutscene has its own sky) and stays hidden after
   * you land, because by then it is a hundred metres behind you and the only
   * way to see it again would be to walk back into the gorge.
   */
  function placeBank(s) {
    const p = s.player.pos;
    // Only near the first lake, and only while the fall is still ahead of you.
    if (usedThisRun || mode !== 'off' || lakeIndex(p.z) !== 0) {
      bankGroup.visible = false;
      return;
    }
    const lip = fallsLipZ(p.x);
    // Behind you, or far enough back that fog has it anyway.
    if (p.z < lip - 4 || p.z > lip + CONFIG.world.fogFar + 40) {
      bankGroup.visible = false;
      return;
    }
    bankGroup.position.set(0, GY, lip);
    bankGroup.visible = true;
  }

  function update(dt, c) {
    const s = (c && c.state) || state;
    placeBank(s);
    bank.uT.value += dt;
    if (mode !== 'off') {
      // Real water does not know it is in slow motion, but this water is.
      set.uT.value += dt * (mode === 'falling' ? 0.42 : 0.8);
      const L = ctx.engine.look;
      if (L) set.uLight.value = Math.min(1.05, 0.26 + (0.2126 * L.sun.r + 0.7152 * L.sun.g + 0.0722 * L.sun.b) * 0.70);
    }

    if (mode === 'off') {
      if (s.phase !== 'playing' || usedThisRun) return 1;
      const p = s.player.pos;
      // Lake 0 only, and only going forwards over its far lip.
      if (lakeIndex(p.z) !== 0) return 1;
      const lip = lipZAt(p.x);
      if (p.z >= lip) return 1;
      // Just over, not miles past: a teleport in a test should not fire this.
      if (p.z < lip - 12) return 1;
      // Wherever you cross it. The cliff does not stop where the lake does: past
      // the end of the water there would otherwise be a way round to the city,
      // which has to stay unseen until you have fallen into it.
      begin();
      return 0.35;
    }

    // SLOW MOTION is returned to the caller as a time scale rather than applied
    // here, because everything else in the frame - the hand's own animation,
    // the mist, the camera easing - has to slow with it or the fall is the only
    // thing that looks slow.
    const scale = mode === 'falling' ? 0.30 : 1;
    t += dt;

    if (mode === 'falling') {
      const u = Math.min(1, t / FALL_TIME);
      // Accelerating, but nothing like real gravity: at 1g this drop is 3.1s of
      // which the last second covers half the distance, and the point of the
      // shot is the middle of the fall. The cubic term is the HANG - the first
      // half second barely moves, so the hand steps off the lip and floats
      // before it goes, which is the beat that makes it read as a fall rather
      // than as a drop through a trapdoor.
      const fall = u * u * u * 0.30 + u * u * 0.56 + u * 0.14;
      const py = -DROP * fall;
      const p = s.player.pos;
      p.set(lipX, GY + py, lipZ - 1.0 - u * 2.0);
      // Turning slowly as it goes, so the hand is not a rigid prop.
      // A slow turn, not a spin: 1.5 radians over five seconds.
      s.player.yaw = entryYaw + u * 1.5;
      poseCamera(u, py);
      if (u >= 1) { mode = 'settling'; t = 0; }
      return scale;
    }

    // settling: hold the shot on the basin for a beat, then hand it all back.
    poseCamera(1, -DROP);
    if (t >= SETTLE_TIME) {
      end();
      if (ctx.save && !ctx.save.data.falls) { ctx.save.data.falls = true; ctx.save.flush(); }
    }
    return 1;
  }

  /** Cuts straight to the landing. Only for someone who has seen all of it once. */
  function skip() {
    if (mode === 'off' || !canSkip()) return false;
    end();
    return true;
  }
  const canSkip = () => !!(ctx.save && ctx.save.data.falls);

  function reset() {
    state.env.scene = '';
    if (mode !== 'off') {
      group.visible = false;
      for (const child of hidden) child.visible = true;
      hidden.length = 0;
      if (ctx.engine && ctx.engine.setCinematic) ctx.engine.setCinematic(null, null);
    }
    mode = 'off';
    t = 0;
    // A run that begins on the city side has nothing left to fall off, and coming
    // back to the lip on dry land is not going over it.
    usedThisRun = state.spawn.z < lipZAt(state.spawn.x);
    bankGroup.visible = false;
  }

  return {
    group,
    /** The cloud bank. Lives in the scene beside `group`, not inside it. */
    bankGroup,
    update,
    reset,
    skip,
    canSkip,
    /** True once this run has been over, which is when the city stops being a secret. */
    used: () => usedThisRun,
    /** True while the cutscene owns the screen. */
    active: () => mode !== 'off',
    /** Diagnostics for the suites. */
    debug: () => ({ mode, t: +t.toFixed(2), used: usedThisRun, lipZ, drop: DROP }),
  };
}
