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
 * of water, two flanking walls, mist, and a basin far below.
 *
 * THREE SHOTS. The long one: over the edge, in the boat if you came in one, and
 * down past the whole of the fall while the camera swings out and back. The short
 * one: close on the rocks at the bottom, where the boat comes apart and the spray
 * takes the lens. And the quiet one: sand, the wave going out, what is left of the
 * boat, and you getting up, with the camera coming round to where it always is.
 *
 * Then the world is running again, a long way on: on a beach, with the city at the
 * far end of it (landingZ in world/biome.js says why there). Nothing about the
 * world moved. The player did not move in Y in any frame the physics was running.
 * Every invariant the collision system rests on is intact, because for all that
 * time there is no collision system.
 *
 * ONE LAKE, ONCE. It fires at lake 0 and nowhere else, and only on the first
 * crossing of a run. A set piece you see every 1152 metres is not a set piece,
 * it is a toll booth.
 */
import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { createFallsSet } from './fallsSet.js';
import { createCloudBank } from './fallsClouds.js';
import { VEILED } from '../world/brim.js';
import { BUILD } from '../engine/matter.js';
import { createSurf } from '../world/surf.js';
import { createWreck } from './wreck.js';
import {
  lakeIndex, lakeCentreZ, lakeCentreX, shoreWarp, LAKE_HALF_Z, fallsLipZ, landingZ,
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
/** How far into the long shot it cuts to the foot of the fall. The rest of the drop is seen from there. */
const CUT_AT = 0.93;
/** Seconds of the second shot: until it hits, and until the spray has the lens. */
const HIT_AFTER = 0.62;
const CRASH_TIME = 2.45;
/** Seconds on the sand before you have your legs back. */
const ASHORE_TIME = 2.9;
/** Where it hits, from the lip: beside the biggest of the boulders in the pool. */
const ROCK = new THREE.Vector3(2.1, 0.9, -7.7);
/** And where somebody with no boat under them goes in: clear of it, and nearer the lens. */
const DEEP = new THREE.Vector3(-0.4, 0, -8.8);

const smooth = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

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
  const bank = createCloudBank(ctx.engine.renderer, { page: ctx.assets.tex.cloudP, lean: BUILD.lean });
  const bankGroup = bank.group;
  // These two outlive the set: they are on the beach with you when it is gone.
  const wreck = createWreck(ctx, ctx.boats.parts);
  const wash = createSurf(ctx);

  /** Spray on the lens, and the light when you open your eyes. Over everything but the way out. */
  const veil = document.createElement('div');
  veil.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none;z-index:4;'
    + 'background:radial-gradient(ellipse at 50% 62%,#fff 0%,#f4fafb 45%,#d9e9ee 100%)';
  document.body.appendChild(veil);
  let veiled = 0;
  function veilTo(k) {
    if (k === veiled) return;
    veiled = k;
    veil.style.display = k > 0.004 ? 'block' : 'none';
    veil.style.opacity = k.toFixed(3);
  }

  // ------------------------------------------------------------------ state
  /** 'off' | 'falling' | 'crash' | 'ashore' */
  let mode = 'off';
  let t = 0;
  let usedThisRun = false;
  let lipX = 0, lipZ = 0;
  /** Everything the cutscene hid, so end() can put exactly it back. */
  const hidden = [];
  const engineScene = () => (ctx.engine && ctx.engine.scene) || ctx.scene;
  let entryYaw = 0;
  /** Did you come over in the boat, and has it hit yet? */
  let inBoat = false, hit = false;
  /** Metres of world between the lip and where you woke up. */
  let carried = 0;
  /** Which way up the hand is, while it is not for the hand to say. */
  const tossed = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  let posed = false;
  const _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const boatAt = new THREE.Vector3(), boatQ = new THREE.Quaternion();
  const thrown = new THREE.Vector3(), spin = new THREE.Vector3();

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
    const boat = ctx.boats ? ctx.boats.handOver() : null;
    inBoat = !!boat;
    hit = false;
    posed = false;
    carried = 0;
    entryYaw = boat ? boat.yaw : state.player.yaw || 0;
    while (entryYaw > Math.PI) entryYaw -= Math.PI * 2;
    while (entryYaw < -Math.PI) entryYaw += Math.PI * 2;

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
    set.water.begin();
    drop(0);
    poseCamera(0, 0);
    bus.emit('falls', { x: lipX, z: lipZ });
  }

  /** Where everybody is `u` of the way through the long shot. Returns how far down. */
  function drop(u) {
    // Accelerating, but nothing like real gravity: at 1g this drop is 3.1s of
    // which the last second covers half the distance, and the point of the
    // shot is the middle of the fall. The cubic term is the HANG - the first
    // half second barely moves, so it goes out over the lip and floats
    // before it goes, which is the beat that makes it read as a fall rather
    // than as a drop through a trapdoor.
    const py = -DROP * (u * u * u * 0.30 + u * u * 0.56 + u * 0.14);
    const p = state.player;
    if (!inBoat) {
      p.grounded = false;
      const out = Math.pow(u / CUT_AT, 1.35);
      p.pos.set(lipX + DEEP.x * out, GY + py, lipZ - 1.0 + (DEEP.z + 1.0) * out);
      // Turning slowly as it goes, so the hand is not a rigid prop.
      // A slow turn, not a spin: 1.5 radians over five seconds.
      p.yaw = entryYaw + u * 1.5;
      return py;
    }
    // The bow goes first. Whichever way it was pointing, the water has it now.
    const tip = smooth(0.03, 0.46, u), out = Math.pow(u / CUT_AT, 1.35);
    boatQ.setFromEuler(_e.set(-1.22 * tip, entryYaw * (1 - 0.7 * tip) + u * 0.5, Math.sin(u * 5.6) * 0.26 * tip));
    boatAt.set(lipX + ROCK.x * out, GY + 0.13 + py, lipZ - 0.7 + (ROCK.z + 0.7) * out);
    sitIn(0.60 * smooth(0.24, 0.5, u) * (1 - smooth(0.66, 0.9, u)), Math.sin(u * 7) * 0.16 * tip);
    return py;
  }

  /** The boat and whoever is in it. `off` is how far they have come up off the seat. */
  function sitIn(off, rock) {
    wreck.ride(boatAt, boatQ);
    tossed.quaternion.copy(boatQ).multiply(_q.setFromEuler(_e.set(rock, rock * 0.7, 0)));
    tossed.position.copy(boatAt).add(_v.set(0, off - 0.06, 0).applyQuaternion(boatQ));
    posed = true;
    const p = state.player;
    p.pos.copy(tossed.position);
    p.boat = 1;                 // elbows in: the fingers still fit between the sides
    p.grounded = true;
  }

  /** The second shot. `k` is seconds into it, `dt` the seconds of this frame. */
  const H0 = DROP * (1 - (Math.pow(CUT_AT, 3) * 0.30 + CUT_AT * CUT_AT * 0.56 + CUT_AT * 0.14));
  const SLOW = 0.52;
  const afloat = (x, z) => GY - DROP + set.water.heightAt(x - lipX, z - lipZ);
  function crash(k, dt) {
    const p = state.player;
    const pool = GY - DROP;
    if (!hit) {
      const v = Math.min(1, k / HIT_AFTER);
      const h = H0 + ((inBoat ? ROCK.y : -0.2) - H0) * (v * 0.7 + v * v * 0.3);
      if (inBoat) {
        boatQ.setFromEuler(_e.set(-1.22 - v * 0.16, entryYaw * 0.3 + CUT_AT * 0.5 + v * 0.1, -0.23 - v * 0.1));
        // It is the bow that touches first, so the middle of it stops short.
        boatAt.set(lipX + ROCK.x, pool + h + 1.5, lipZ + ROCK.z);
        sitIn(0.10 * v, 0.05);
      } else {
        posed = true;
        tossed.position.set(lipX + DEEP.x, pool + h, lipZ + DEEP.z);
        tossed.quaternion.setFromEuler(_e.set(-0.5 - v * 0.7, entryYaw + CUT_AT * 1.5, 0.3 * v));
        p.pos.copy(tossed.position);
        p.grounded = false;
      }
      if (v >= 1) {
        hit = true;
        p.boat = 0;
        p.grounded = false;
        // Out of the water as it stands there just now: it heaves by a metre, and a splash under it is no splash.
        const at = inBoat ? _v.set(ROCK.x, 0, ROCK.z) : _v.set(tossed.position.x - lipX, 0, tossed.position.z - lipZ);
        at.y = -DROP + Math.max(0, set.water.heightAt(at.x, at.z)) + (inBoat ? 0.25 : 0.05);
        set.splash.hit(at.x - (inBoat ? 0.5 : 0), at.y, at.z - (inBoat ? 0.9 : 0), inBoat ? 1.15 : 0.7);
        if (inBoat) wreck.smash(_v.set(lipX + ROCK.x, pool + ROCK.y, lipZ + ROCK.z));
        thrown.set(-2.2, inBoat ? 7.4 : -5.0, inBoat ? -4.6 : 0);
        spin.set(-3.4, 1.6, inBoat ? 2.4 : 0);
        bus.emit('shake', { amount: 0.9 });
        bus.emit('land', { hard: true });
      }
    } else {
      const s = dt * SLOW;
      if (inBoat) wreck.fly(s, afloat);
      set.splash.run(s * 1.25);
      thrown.y -= 11 * s;
      tossed.position.addScaledVector(thrown, s);
      tossed.quaternion.premultiply(_q.setFromAxisAngle(_v.copy(spin).normalize(), spin.length() * s));
      p.pos.copy(tossed.position);
    }
    // Low on the water and a boat's length or two away: it comes down INTO the
    // picture, with the fall behind it, and then it comes at you.
    const after = Math.max(0, k - HIT_AFTER);
    const jolt = hit ? 0.20 * Math.exp(-after * 3.4) : 0;
    _camPos.set(
      lipX + ROCK.x - 6.4 + after * 0.4 + Math.sin(k * 61) * jolt,
      pool + 1.9 + after * 0.5 + Math.sin(k * 73 + 1) * jolt,
      lipZ + ROCK.z - 4.6 - after * 0.7,
    );
    const eye = hit ? 1.7 + Math.min(1.2, after * 1.4) : Math.max(1.7, (tossed.position.y - pool) * 0.62);
    _camLook.set(lipX + ROCK.x * 0.9, pool + eye, lipZ + ROCK.z);
    if (ctx.engine && ctx.engine.setCinematic) ctx.engine.setCinematic(_camPos, _camLook, 54);
    veilTo(smooth(HIT_AFTER + 1.05, CRASH_TIME - 0.16, k));
  }

  /** Put the set away, and bring the world back round a beach a long way on. */
  function washUp() {
    mode = 'ashore';
    t = 0;
    set.uMist.value = 1;
    state.env.scene = '';
    group.visible = false;
    set.splash.off();
    wreck.drop();
    for (const child of hidden) child.visible = true;
    hidden.length = 0;

    const p = state.player.pos;
    p.set(lipX, GY, landingZ(lipX));
    // The beach is standing before anyone lies on it, so that the landing can be
    // looked for: a clear patch, with clear air behind it for the camera.
    if (ctx.world && ctx.world.primeAround) {
      ctx.world.primeAround(p.x, p.z, state.levelIndex | 0);
      p.x = clearLanding(p.x, p.z);
      p.y = ctx.world.sampleGroundY(p.x, p.z);
    }
    carried = lipZ - p.z;
    state.player.vel.set(0, 0, 0);
    state.player.yaw = 0;
    state.player.boat = 0;
    state.player.hull = 0;
    if (inBoat) wreck.ashore(p.x, p.z);
    wash.come(p.x, p.y, p.z, set.uLight.value, inBoat ? wreck.inTheWay(p) : [{ x: p.x, z: p.z, r: 0.3 }]);

    // The Protector went over too, and comes up the beach behind you. Put
    // it at its spawn distance rather than calling monster.reset(), which would
    // also hand back its base speed and size and undo the whole run's ladder.
    const m = state.monster;
    m.pos.set(p.x + 3, m.pos.y, p.z + CONFIG.monster.spawnDistance);
    m.vel.set(0, 0, 0);
    m.distanceToPlayer = CONFIG.monster.spawnDistance;
    m.proximity = 0;
    if (ctx.engine && ctx.engine.cut) ctx.engine.cut();
  }

  /** The third shot: face down in the sand, and then up. Ends on the chase camera's own mark. */
  function comeRound(k) {
    const p = state.player;
    const up = smooth(1.15, 1.95, k);
    posed = true;
    tossed.quaternion.setFromEuler(_e.set(-0.16, 0.9, 1.02)).slerp(_q.identity(), up);
    tossed.position.copy(p.pos);
    tossed.position.y += 0.34 * (1 - up) + Math.sin(up * Math.PI) * 0.30;
    p.grounded = up > 0.55;
    const on = smooth(0.75, ASHORE_TIME - 0.1, k);
    ctx.engine.chasePose(p.pos, _camPos, _camLook);
    _v.set(p.pos.x + 1.7, p.pos.y + 1.35 + k * 0.10, p.pos.z + 2.7);
    _camPos.lerpVectors(_v, _camPos, on);
    _v.set(p.pos.x - 0.5, p.pos.y + 0.42, p.pos.z - 2.4);
    _camLook.lerpVectors(_v, _camLook, on);
    ctx.engine.setCinematic(_camPos, _camLook, 52 + (CONFIG.camera.fov - 52) * on);
    veilTo(1 - smooth(0.05, 0.85, k));
  }

  /** On your feet: the run goes on. */
  function finish() {
    mode = 'off';
    posed = false;
    veilTo(0);
    if (ctx.engine && ctx.engine.setCinematic) ctx.engine.setCinematic(null, null);
    state.player.grounded = true;
    state.player.vel.set(0, 0, 0);
    // Snap the chase rig onto its target before anything is drawn. It is there
    // already after the whole of it; someone who cut it short is not.
    if (ctx.engine && ctx.engine.snapCamera) ctx.engine.snapCamera(state.player.pos);
    state.phase = 'playing';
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
    // And ends low enough to have the pool in it: what boils down there is half of what there is to see.
    const aimY = py * (1 - 0.55 * ease) - 4.0 - ease * 9.2;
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
    // It stands where the edge is, and comes round on itself for whoever walks along it: see there.
    bankGroup.position.set(0, GY, 0);
    bankGroup.visible = true;
  }

  const brightness = (L) => Math.min(1.05, 0.26 + (0.2126 * L.sun.r + 0.7152 * L.sun.g + 0.0722 * L.sun.b) * 0.70);

  function update(dt, c) {
    const s = (c && c.state) || state;
    placeBank(s);
    VEILED.value = bankGroup.visible ? 1 : 0;
    if (bankGroup.visible) bank.run(dt, s.player.pos, ctx.engine.look);
    if (mode !== 'off') {
      // Real water does not know it is in slow motion, but this water is.
      const slow = dt * (mode === 'falling' ? 0.56 : SLOW), L = ctx.engine.look;
      set.uT.value += slow;
      if (L) { set.uLight.value = brightness(L); set.water.light(L); }
      if (mode !== 'ashore') { set.water.run(slow); set.water.spray.hand(s.player.pos.x - lipX, s.player.pos.y - GY, s.player.pos.z - lipZ); }
    } else if (s.phase === 'playing' && !usedThisRun) set.water.prepare(1.5);   // it is got ready in the forest, a little a frame

    wash.run(dt, ctx.engine.look, ctx.camera);
    if (wash.on()) wreck.awash(dt, wash);
    if (mode === 'off') {
      if (usedThisRun) wreck.tidy(s.player.pos);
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
    t += dt;

    if (mode === 'falling') {
      const u = t / FALL_TIME;
      if (u < CUT_AT) {
        poseCamera(u, drop(u));
        return 0.30;
      }
      mode = 'crash';
      t = 0;
      set.uMist.value = 0.35;
      if (ctx.engine && ctx.engine.cut) ctx.engine.cut();
    }
    if (mode === 'crash') {
      if (t < CRASH_TIME) { crash(t, dt); return SLOW; }
      washUp();
    }
    comeRound(t);
    if (t >= ASHORE_TIME) {
      finish();
      if (ctx.save && !ctx.save.data.falls) { ctx.save.data.falls = true; ctx.save.flush(); }
    }
    return 1;
  }

  /** Cuts straight to the beach. Only for someone who has seen all of it once. */
  function skip() {
    if (mode === 'off' || !canSkip()) return false;
    if (mode !== 'ashore') washUp();
    finish();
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
    posed = inBoat = hit = false;
    carried = 0;
    veilTo(0);
    set.uMist.value = 1;
    set.splash.off();
    wreck.drop();
    wash.off();
    // A run that begins on the city side has nothing left to fall off, and coming
    // back to the lip on dry land is not going over it.
    usedThisRun = state.spawn.z < lipZAt(state.spawn.x);
    bankGroup.visible = false;
    set.gorge.wake();       // the first run has begun: now there is time to fetch the rock
  }

  return {
    group,
    gorge: () => set.gorge,
    /** The cloud bank. Lives in the scene beside `group`, not inside it. */
    bankGroup,
    cloud: () => bank,
    /** What is left of the boat, and the wave that brought it. Beside `group` as well. */
    wreck,
    wash: wash.mesh,
    surf: wash,
    update,
    reset,
    skip,
    canSkip,
    /** True once this run has been over, which is when the city stops being a secret. */
    used: () => usedThisRun,
    /** True while the cutscene owns the screen. */
    active: () => mode !== 'off',
    /** On the sand, and the world is back, but nothing in it has started yet. */
    ashore: () => mode === 'ashore',
    /** How the hand lies in the air, or on the ground. Null when that is its own affair. */
    pose: () => (posed ? tossed : null),
    /** Metres you were carried rather than ran. */
    carried: () => carried,
    /** Diagnostics for the suites. */
    debug: () => ({ mode, t: +t.toFixed(2), used: usedThisRun, lipZ, drop: DROP, inBoat, hit, carried, wreck: wreck.debug() }),
  };
}
