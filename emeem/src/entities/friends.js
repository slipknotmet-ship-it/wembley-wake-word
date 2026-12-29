import * as THREE from 'three';
import { waterNear, inFallsVoid } from '../world/biome.js';
import { createFriendsMaterial } from './friendsSkin.js';
import { createFriend, wrapPi } from './friendsRig.js';

/**
 * entities/friends.js  -  two people out for a walk.
 *
 * A grown-up and a kid who turn up now and then, stroll across somewhere ahead
 * of you, stop, wave, and stroll on. They are not part of the game: nothing
 * collides with them, nothing scores, nothing makes a sound and the Protector
 * does not know they exist. This file decides WHEN they come and WHERE they
 * walk; friendsRig.js moves them, friendsBody.js and friendsSkin.js are what
 * they look like.
 *
 * THE WAVE HAS TO BE SEEN, and that is the whole difficulty. The player runs at
 * seven metres a second and a wave takes three, so somebody who starts waving
 * twelve metres ahead is behind the camera before his arm is up. The meeting is
 * therefore planned backwards from the moment of the wave: work out where the
 * player will be, put the stopping place that far beyond it, and start the walk
 * early enough to be there in time.
 *
 * TWO WAYS IN. If you are standing about they walk in past the edge of the
 * screen. If you are running they cannot: the edge of the picture, out where
 * they have to be, sweeps outwards faster than a person walks. So then they
 * come out of the haze, already walking, at a distance where they are a dozen
 * pixels tall. And if you are running sideways it is the picture that sweeps
 * over them, so they walk where it is going to be. Run AWAY from where the
 * camera looks and nobody can be met at all: then they simply wait.
 *
 * THEY ARE NEVER IN DANGER. A place within seven metres of the Protector is
 * never chosen. If it comes near later they jog out of its way, cheerfully and
 * well before it arrives; and if it is ever put down right beside them they are
 * simply not there any more in the frame that would have shown it. They walk
 * round brambles, mud, quicksand and steam, and no rock is ever aimed near them.
 */

const TAN_V = Math.tan((68 / 2) * Math.PI / 180);
const CAM_BACK = 5.4;
const WALK = 1.30, JOG = 3.7;
/** How far apart they walk: the kid half a step ahead, on the side nearer the camera. */
const FORE = 0.62, ASIDE = 0.44;
/** The steepest sand they will walk on, and the steepest they will stop on. */
const STEEP = 0.62, LEVEL = 0.26;
/** How far the Protector's hands reach from its middle, at size 1. It runs with
 *  its arms held out, so this is twice the box it collides with; and swimming,
 *  it reaches further still. */
const REACH = 1.88, STROKE = 2.55;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + (b - a) * Math.random();

/** Things that stand up off the ground but have no collider to be found by. The
 *  rocks are the low ones you run straight over; a shoe would go into them. */
const SOFT = /^(bush|shrub|buoy|crate|tyre|bench|hydrant|bin1|trash|carton|rock|branch)/;

export function createFriends(ctx) {
  const { state, world } = ctx;
  const skin = createFriendsMaterial(THREE, ctx.renderer);
  const ground = (x, z) => world.sampleGroundY(x, z);
  const grownup = createFriend('grownup', skin.material, ground), kid = createFriend('kid', skin.material, ground);
  const group = new THREE.Group();
  group.name = 'friends';
  group.visible = false;
  group.add(grownup.mesh, kid.mesh);

  // ------------------------------------------------------------------- state
  let phase = 'away';            // away, stroll, wait, turn, wave, leave, dodge
  let lead = null, tail = null;  // whoever sets the pace, and whoever keeps up
  let nextAt = 0, t = 0, age = 0, visits = 0, waves = 0, fade = 0, unseen = 0, warmed = false, wasPlaying = false;
  let dir = 1;                   // which way they are crossing: +1 is screen right
  let flank = 1, settled = false, calm = 0, followIn = 0, pace = WALK, seenYet = false, stalled = 0, missed = 0, looked = true, pickIn = 0, exitH = 0, waveFor = 3, chatIn = 2, chat = 0, skipIn = 3, skipFor = 0, skipLead = 0, held = 0, waved = false;
  const stand = { x: 0, z: 0 }, from = { x: 0, z: 0 };
  const spin = { grownup: 0, kid: 0 };
  // How fast you are really getting along, with the wobble taken out. Taken from
  // where you were and not from the velocity: held against a boulder that still
  // says seven metres a second, and they would plan to meet you fifty metres on.
  const run = { x: 0, z: 0 }, was = { x: 0, z: 0 };
  // And which way you are drifting over several seconds: weaving round trees
  // comes to nothing here, running on a slant does not.
  let drift = 0;

  const hits = [], lo = { x: 0, y: 0, z: 0 }, hi = { x: 0, y: 0, z: 0 };
  const soft = new Float32Array(3 * 400);
  let softN = 0;

  // ---------------------------------------------------------- is it clear?
  function boxed(x, y0, y1, z, r) {
    lo.x = x - r; lo.y = y0; lo.z = z - r; hi.x = x + r; hi.y = y1; hi.z = z + r;
    return world.queryAABB(lo, hi, hits).length > 0;
  }
  const wetOrVoid = (x, z) => waterNear(x, z, 1.8) || inFallsVoid(x, z, 2.5);
  /** Something lying there that nobody would tread in, or a prize standing there. */
  const nasty = (x, z) => (ctx.hazards && ctx.hazards.near(x, z, 0.45)) || (ctx.pickups && ctx.pickups.near(x, z, 0.9));
  /** Flat enough to stand about on? */
  const level = (x, z) => Math.abs(ground(x + 0.3, z) - ground(x - 0.3, z)) < 0.6 * LEVEL && Math.abs(ground(x, z + 0.3) - ground(x, z - 0.3)) < 0.6 * LEVEL;

  /** Bushes and litter have no colliders, but nobody walks through a bush. Nor
   *  do they stop with a sweet floating through somebody's middle. */
  let sweets = null;
  function gatherSoft(px, pz) {
    softN = 0;
    sweets = sweets || ctx.scene.getObjectByName('emeems');
    if (sweets) for (const o of sweets.children) {
      if (!o.isMesh || !o.visible || softN >= 80 || Math.abs(o.position.x - px) > 30) continue;
      soft[softN * 3] = o.position.x; soft[softN * 3 + 1] = o.position.z; soft[softN * 3 + 2] = 0.45; softN++;
    }
    const P = world.props;
    if (!P) return;
    for (const name in P.kinds) {
      if (!SOFT.test(name)) continue;
      const size = P.info[name] ? P.info[name].size : null, half = size ? Math.max(size[0], size[2]) * 0.5 : 0.5;
      const k = P.kinds[name];
      for (let b = 0; b < 2; b++) {
        const mesh = b ? k.far.mesh : k.near.mesh, a = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count && softN < 400; i++) {
          const o = i * 16, x = a[o + 12], z = a[o + 14];
          if (Math.abs(x - px) > 22 || z > pz + 6 || z < pz - 74) continue;
          const wide = Math.hypot(a[o], a[o + 2]) * half * 0.85;
          if (wide < 0.18) continue;                               // a pebble
          soft[softN * 3] = x; soft[softN * 3 + 1] = z; soft[softN * 3 + 2] = wide; softN++;
        }
      }
    }
  }
  function inBush(x, z, r) {
    for (let i = 0; i < softN; i++) {
      const dx = soft[i * 3] - x, dz = soft[i * 3 + 1] - z, R = soft[i * 3 + 2] + r;
      if (dx * dx + dz * dz < R * R) return true;
    }
    return false;
  }

  /** Can one person walk this line? `far` is how close it may come to the Protector. */
  function lineClear(ax, az, bx, bz, r, far, bushes) {
    const long = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(long / 0.45));
    const M = state.monster.pos;
    let under = ground(ax, az);
    for (let i = 0; i <= n; i++) {
      const x = mix(ax, bx, i / n), z = mix(az, bz, i / n);
      const g = ground(x, z);
      if (Math.abs(g - under) > STEEP * long / n + 0.01) return false;
      under = g;
      if (wetOrVoid(x, z) || boxed(x, 0.06, 1.95 + g, z, r) || nasty(x, z)) return false;
      if (far && Math.hypot(x - M.x, z - M.z) < far) return false;
      if (bushes && inBush(x, z, 0.25)) return false;
    }
    return true;
  }

  /** Would the wave be hidden behind a tree or a boulder from here? `y` is chest height. */
  function inSight(cx, cz, x, z, y0) {
    const n = Math.ceil(Math.hypot(cx - x, cz - z) / 0.8), up = y0 + ground(x, z);
    for (let i = 1; i < n - 1; i++) {
      const k = i / n, y = mix(up, 2.9, k), px = mix(x, cx, k), pz = mix(z, cz, k);
      if (ground(px, pz) > y - 0.1 || boxed(px, y - 0.25, y + 0.25, pz, 0.22)) return false;
    }
    return true;
  }

  /** A phone on its side, which is how this is played: a wide, low picture with
   *  room in it for somebody close by, and where anybody further off is tiny. */
  const lying = () => TAN_V * ctx.camera.aspect > 0.8;
  /** How far ahead the turn has to begin for the wave to be seen at this speed. */
  const meetAt = (w) => clamp(9 + (lying() ? 1.75 : 2.2) * w, 9, 25);
  /** How fast you are coming. Somebody pushing forwards against a tree trunk is
   *  not standing about: he will be off again in a moment. But only a moment. */
  const coming = () => Math.max(0, -run.z, state.input.z > 0.4 && -run.z < 5 && stalled < 2 ? 5 : 0);

  /** Your sideways speed if it is one you are keeping up, or nothing. */
  const slant = () => (Math.abs(drift) > 3.1 && drift * run.x > 0 ? run.x : 0);

  /**
   * You weave about; they notice. While there is still time, the place they are
   * making for slides along to stay beside the path you are really on.
   */
  function follow(w, ahead) {
    if (!looked && state.player.pos.z - stand.z < 36) {
      // The far end of the plan was not all laid out yet when it was made. Now
      // it is: if a branch has turned up on the very spot, stop beside it.
      looked = true; gatherSoft(state.player.pos.x, state.player.pos.z);
      const m = lead.m, far = tail ? (stand.x > m.x ? FORE : -FORE) : 0;
      for (let k = 0; k < 9; k++) {
        const x = stand.x + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 0.55;
        if (inBush(x, stand.z, 0.25) || !level(x, stand.z) || (tail && inBush(x + far, stand.z + ASIDE, 0.25)) || (k && !lineClear(m.x, m.z, x + far, stand.z, 0.5, 7, false))) continue;
        stand.x = x;
        break;
      }
    }
    if (w < 1.6 || ahead < meetAt(w) + 5) return;
    // On a slant, the place to be is where you will be half way through the wave.
    const m = lead.m, across = slant(), lane = state.player.pos.x + (across ? across * ((ahead - meetAt(w)) / w + 1.2) : clamp(run.x, -3, 3) * 0.8);
    const off = stand.x - lane, room = Math.max(3.1, (9 + CAM_BACK) * TAN_V * ctx.camera.aspect - 1.3);
    if (across ? Math.abs(off) < 2.8 : Math.abs(off) > 2.5 && Math.abs(off) < room) return;
    for (let k = 0; k < 2; k++) {
      const s = (off < 0 ? -1 : 1) * (k ? -1 : 1), x = lane + s * (across ? 0.8 : 2.9);
      // Never back across your path once you are nearly there.
      if (k && ahead < meetAt(w) + 18) return;
      if (Math.abs(x - m.x) > 14 || !level(x, stand.z) || !lineClear(m.x, m.z, x, stand.z, 0.5, 7, true)) continue;
      const far = tail ? Math.sign(x - m.x || s) * FORE : 0;
      const eye = stand.z + meetAt(w) + CAM_BACK;
      if (!inSight(lane - across * 1.2, eye, x, stand.z, 1.0) || !inSight(lane, eye - 8, x + far, stand.z, 0.7)) continue;
      if (far && !lineClear(tail.m.x, tail.m.z, x + far, stand.z + ASIDE, 0.42, 7, true)) continue;
      stand.x = x;
      if (Math.abs(x - m.x) > 0.5) { dir = x > m.x ? 1 : -1; phase = 'stroll'; if (tail) flank = -Math.sin(Math.atan2(x - m.x, stand.z - m.z)) > 0 ? 1 : -1; }
      return;
    }
  }

  // --------------------------------------------------------------- the plan
  function plan(opts) {
    const P = state.player.pos;
    if (state.player.boat) return false;
    const w = coming(), quick = w > 1.6;
    const tanH = TAN_V * ctx.camera.aspect, close = lying();
    const across = slant(), passing = !quick && across !== 0;
    // Backing away from the picture, or only just off to one side: hold on.
    if (!opts.stand && (run.z > 1.5 || (!quick && !passing && Math.abs(run.x) > 2.5))) return false;
    const lane = P.x + clamp(run.x, -2.5, 2.5);
    gatherSoft(P.x + across * (quick ? 6 : 3), P.z);
    // Standing among dunes the nearest strip is often walled off from both sides,
    // so when the good places are used up they look further out. And if it has
    // been no, over and over for some seconds, then they come down a gap from
    // straight ahead, out of the haze as they do for a runner.
    const tries = quick ? 12 : 30;
    for (let n = 0; n < tries; n++) {
      const wide = !quick && n > 7, down = wide && missed > 10 && n > 13;
      const roll = Math.random();
      const who = opts.who || (roll < 0.74 ? 'both' : roll < 0.87 ? 'grownup' : 'kid');
      const d = opts.side || (Math.random() < 0.5 ? -1 : 1);
      let sx, sz, ax, az, seen, path = lane, sweep = 0;       // the lane you will be in when it matters, and how it moves
      if (opts.stand) { sx = opts.stand.x; sz = opts.stand.z; }
      if (quick) {
        const D = meetAt(w);
        // Not beyond 66 m: the bushes past there are not known yet.
        const ahead = opts.stand ? P.z - sz : clamp(D + w * rand(5.6, 6.6), 45, 66);
        // Clear of the player's own path, but not so far out that a tall
        // narrow phone has lost them by the time they are close.
        const room = clamp((8 + CAM_BACK) * tanH - 1.3, 2.9, 5.2);
        if (across) { path = P.x + across * ((ahead - D) / w + 1.2); sweep = across; }
        if (!opts.stand) { sx = path + (across ? rand(-2, 2) : d * (close ? rand(2.6, 4.0) : rand(2.8, room))); sz = P.z - ahead; }
        const length = clamp(WALK * ((ahead - D) / w) - 0.8, 3.5, 9), slope = rand(-0.38, 0.38);
        ax = sx - d * length * Math.cos(slope); az = sz + length * Math.sin(slope);
        seen = true;
      } else if (passing) {
        // They are strolling along out there and the picture arrives. Further
        // off, because at arm's length it would be over them and gone.
        const ahead = opts.stand ? P.z - sz : close ? rand(8, 12) : rand(15.5, 19.5);
        const length = rand(3, 5.5), T = length / WALK, slope = rand(-0.4, 0.4);
        path = P.x + across * T;
        if (!opts.stand) { sx = path + Math.sign(across) * Math.min((ahead + CAM_BACK) * tanH + 0.5, 13); sz = P.z - ahead; }
        ax = sx - d * length * Math.cos(slope); az = sz + length * Math.sin(slope);
        seen = false;
      } else {
        const ahead = opts.stand ? P.z - sz : close ? (wide ? rand(6, 16) : rand(4.4, 6.2)) : wide ? rand(9, 18) : rand(9.3, 11.5);
        const half = Math.min((ahead + CAM_BACK) * tanH, 8);
        if (!opts.stand) {
          const off = (wide ? rand(-0.78, 0.7) : rand(-0.5, 0.42)) * half;
          // Never straight behind the hand, which is standing in the middle.
          sx = lane + d * (Math.abs(off) < 1.6 ? (off < 0 ? -1.6 : 1.6) : off); sz = P.z - ahead;
        }
        // On a wide screen the edge is a long way off, unless they come in close by.
        const near = wide ? rand(1.5, ahead + 8) : n > 3 ? rand(2.5, ahead) : close ? rand(2.5, 5) : ahead + rand(-2.5, 1);
        ax = lane - d * ((near + CAM_BACK) * tanH + 1.9); az = P.z - near;
        seen = false;
        if (down) { if (!opts.stand) sz = P.z - rand(13, 18); ax = sx + rand(-7, 7); az = P.z - rand(30, 34); seen = true; }
      }
      if (opts.from) { ax = opts.from.x; az = opts.from.z; }
      const len = Math.hypot(sx - ax, sz - az);
      if (len > 19 || !level(sx, sz)) continue;
      // Past you at arm's length is too near: they would have to vanish.
      if (!quick && !passing) {
        const k = clamp(((P.x - ax) * (sx - ax) + (P.z - az) * (sz - az)) / (len * len), 0, 1);
        if (Math.hypot(mix(ax, sx, k) - P.x, mix(az, sz, k) - P.z) < 2.6) continue;
      }
      // Not across a lake from you, or past the lip of the falls.
      let shore = false;
      for (let z = P.z - 2; z > sz; z -= 4) if (waterNear(path, z, 0.5) || inFallsVoid(path, z, 1)) { shore = true; break; }
      if (shore) continue;

      const h = Math.atan2(sx - ax, sz - az), fx = Math.sin(h), fz = Math.cos(h);
      const f = -fx > 0 ? 1 : -1;                    // the side of them that faces the camera
      const ox = who === 'both' ? fx * FORE + Math.cos(h) * f * ASIDE : 0, oz = who === 'both' ? fz * FORE - Math.sin(h) * f * ASIDE : 0;
      // Never out of thin air: whoever does not come out of the haze starts from
      // outside the picture as it is this moment, not as it ought to be.
      if (!seen && !opts.from && (inside(ax, az) > -0.9 || (who === 'both' && inside(ax + ox, az + oz) > -0.9))) continue;
      if (!lineClear(ax, az, sx + fx * 0.4, sz + fz * 0.4, 0.42, 7, true)) continue;
      if (who === 'both' && !lineClear(ax + ox, az + oz, sx + ox + fx * 0.4, sz + oz + fz * 0.4, 0.42, 7, true)) continue;
      const eye = (quick ? Math.min(P.z, sz + meetAt(w)) : P.z) + CAM_BACK;
      // From where you will be when it starts, and from half and a third as far.
      let plain = true;
      for (let k = 0; k < 3 && plain; k++) {
        const u = k === 0 ? 1 : k === 1 ? 0.68 : 0.48;
        const z = sz + (eye - sz) * u, x = path + sweep * ((1 - u) * (eye - sz) / Math.max(w, 1) - 1.2);
        plain = inSight(x, z, sx, sz, 1.0) && (who !== 'both' || inSight(x, z, sx + ox, sz + oz, 0.55));
      }
      // Fussy at first; by the last tries, glad of anywhere at all, since the view
      // opens and closes as you run. It will not if you are standing still.
      if (!plain && (!quick || n < tries - 2)) continue;
      // Somewhere to go afterwards. Straight on is best.
      let out = NaN;
      for (let k = 0; k < 7; k++) {
        const e = d * Math.PI / 2 + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 0.32;
        if (lineClear(sx, sz, sx + Math.sin(e) * 6, sz + Math.cos(e) * 6, 0.60, 0, k < 5)) { out = e; break; }
      }
      if (Number.isNaN(out)) continue;

      dir = d; flank = f; exitH = out;
      stand.x = sx; stand.z = sz; from.x = ax; from.z = az;
      begin(who, h, ox, oz, seen); looked = !seen;
      return true;
    }
    missed++;
    return false;
  }

  function begin(who, h, ox, oz, seen) {
    lead = who === 'kid' ? kid : grownup;
    tail = who === 'both' ? kid : null;
    lead.place(from.x, from.z, h); lead.m.v = WALK;
    if (tail) { tail.place(from.x + ox, from.z + oz, h); tail.m.v = WALK; }
    grownup.mesh.visible = who !== 'kid'; kid.mesh.visible = who !== 'grownup';
    group.visible = true;
    spin.grownup = spin.kid = 0;
    fade = seen ? 0 : 1;
    phase = 'stroll'; waved = false; held = t = age = unseen = calm = pickIn = 0; followIn = 0.5; pace = WALK; seenYet = false;
    settled = false; skipFor = 0; skipLead = 0; skipIn = rand(1.2, 3.5); chatIn = rand(0.6, 2); chat = 0;
    waveFor = rand(3.0, 3.6);
    visits++; missed = 0;
  }

  /** Away, this instant, wherever they were. */
  function hide(wait) {
    phase = 'away'; group.visible = false; lead = tail = null; fade = 0;
    nextAt = state.time + wait;
  }

  // ------------------------------------------------------------- one person
  /** Turns toward a heading the way a person does, and walks the way he faces. */
  function steer(f, want, speed, dt) {
    const m = f.m, err = wrapPi(want - m.h), brisk = m.jog;
    spin[f.kind] = damp(spin[f.kind], clamp(err * 4.5, -2.7 - 2 * brisk, 2.7 + 2 * brisk), 10, dt);
    m.h = wrapPi(m.h + spin[f.kind] * dt);
    const go = speed * clamp(Math.cos(err) * 1.2, 0.15, 1);
    m.v = Math.max(0, m.v + clamp(go - m.v, -(3 + 5 * brisk) * dt, (2.4 + 5 * brisk) * dt));
    if (speed === 0 && m.v < 0.04) m.v = 0;
    const x = m.x + Math.sin(m.h) * m.v * dt, z = m.z + Math.cos(m.h) * m.v * dt;
    // The way was looked over before they set off, so this is a belt and braces:
    // cutting a corner may graze something, and then it is mark time and look again.
    if (m.v > 0 && boxed(x, 0.06, 1.7 + m.y, z, 0.24) && !boxed(m.x, 0.06, 1.7 + m.y, m.z, 0.24)) { m.v = 0; pickIn = 0; return; }
    m.x = x; m.z = z;
  }
  const toCamera = (m) => Math.atan2(ctx.camera.position.x - m.x, ctx.camera.position.z - m.z);

  function lookAt(m, x, y, z, much, dt) {
    m.lookX = x; m.lookY = y; m.lookZ = z;
    m.look = damp(m.look, much, 5, dt);
  }

  /** The kid keeps his place beside the grown-up, more or less. */
  function keepUp(dt, speed) {
    const m = tail.m, L = lead.m, s = Math.sin(L.h), c = Math.cos(L.h);
    // Every so often walking is not enough.
    if (phase === 'stroll' || phase === 'leave') {
      if (skipFor > 0) skipFor -= dt; else { skipIn -= dt; if (skipIn <= 0) { skipFor = rand(1.3, 2.4); skipIn = rand(3, 7); } }
    } else skipFor = 0;
    skipLead = damp(skipLead, skipFor > 0 ? 1.3 : 0, 1.3, dt);
    const fore = FORE + skipLead;
    const dx = L.x + s * fore + c * flank * ASIDE - m.x, dz = L.z + c * fore - s * flank * ASIDE - m.z;
    const vx = s * L.v + dx * 1.7, vz = c * L.v + dz * 1.7;
    const v = Math.min(Math.hypot(vx, vz), speed * mix(1.55, 1.2, m.jog));
    m.skip = damp(m.skip, skipFor > 0 && v > 1 ? 1 : 0, 6, dt);
    steer(tail, v > 0.3 ? Math.atan2(vx, vz) : m.h, v > 0.22 ? v : 0, dt);
  }

  // ----------------------------------------------------------------- danger
  /** Seconds from now, up to `ahead`, at which this gets closest; and how close. */
  function nearest(m, ox, oz, vx, vz, ahead) {
    const dx = ox - m.x, dz = oz - m.z, vv = vx * vx + vz * vz;
    const s = vv > 0.01 ? clamp(-(dx * vx + dz * vz) / vv, 0, ahead) : 0;
    return Math.hypot(dx + vx * s, dz + vz * s);
  }

  /** Which way to go to be out of everybody's way: away, but never into a tree. */
  function wayOut() {
    const m = lead.m, M = state.monster, P = state.player;
    let best = exitH, top = -1e9;
    for (let k = 0; k < 16; k++) {
      const h = (k / 16) * Math.PI * 2, s = Math.sin(h), c = Math.cos(h);
      let score = -0.5 * Math.abs(wrapPi(h - m.h));
      if (nearest(m, ctx.camera.position.x, ctx.camera.position.z, -s, -c, 9) < 3) score -= 4;
      for (let q = 1; q <= 3; q++) {
        const u = q * 0.45, x = m.x + s * JOG * u, z = m.z + c * JOG * u;
        score += Math.min(9, Math.hypot(M.pos.x + M.vel.x * u - x, M.pos.z + M.vel.z * u - z));
        score += 0.6 * Math.min(4, Math.hypot(P.pos.x + P.vel.x * u - x, P.pos.z + P.vel.z * u - z));
      }
      if (!lineClear(m.x, m.z, m.x + s * 3.2, m.z + c * 3.2, 0.5, 0, false)) score -= 40;
      if (score > top) { top = score; best = h; }
    }
    return best;
  }

  /** Metres inside the side of the picture; negative is that far outside it.
   *  `soon` is seconds from now, if you go on as you are. */
  function inside(x, z, soon = 0) {
    const C = ctx.camera, depth = C.position.z - z - soon * Math.max(0, -run.z);
    return depth < 0.5 ? -99 : depth * Math.tan((C.fov / 2) * Math.PI / 180) * C.aspect - Math.abs(x - C.position.x - soon * run.x);
  }
  /** Has the camera lost him? The margin is for the shadow as much as for him. */
  const outOfView = (m) => inside(m.x, m.z) < -2.2;

  // ------------------------------------------------------------- every frame
  function update(dt) {
    if (state.phase !== 'playing') {
      if (phase !== 'away') hide(0);
      group.visible = false;
      // Behind the start card and behind the camera, once, so the shadow shader
      // for a skinned figure is built now and not in the middle of a run.
      if (!warmed && state.phase === 'menu') {
        warmed = true; group.visible = true; skin.uniforms.uFade.value = 0;
        for (const f of [grownup, kid]) { f.place(state.player.pos.x + (f === kid ? 1 : 0), state.player.pos.z + CAM_BACK + 5, 0); f.update(0.016); }
      }
      wasPlaying = false;
      return;
    }
    // Back from the falls, or at the start of a run: not straight away.
    if (!wasPlaying) { wasPlaying = true; run.x = run.z = drift = stalled = 0; was.x = state.player.pos.x; was.z = state.player.pos.z; group.visible = phase !== 'away'; nextAt = Math.max(nextAt, state.time + rand(12, 19)); }
    if (dt > 0) {
      const { x, z } = state.player.pos;                          // clamped, for being carried off somewhere
      run.x = damp(run.x, clamp((x - was.x) / dt, -12, 12), 2, dt); run.z = damp(run.z, clamp((z - was.z) / dt, -12, 12), 2, dt);
      drift = damp(drift, run.x, 0.3, dt);
      was.x = x; was.z = z;
    }
    stalled = run.z > -1.5 ? stalled + dt : 0;

    if (phase === 'away') {
      if (state.time < nextAt) return;
      if (!plan(NONE)) { nextAt = state.time + 0.3; return; }
    }
    t += dt; age += dt;

    const P = state.player.pos, M = state.monster, L = lead.m, K = tail ? tail.m : L, cam = ctx.camera.position;
    const w = coming(), ahead = P.z - L.z;
    const bulk = (waterNear(M.pos.x, M.pos.z, 1) ? STROKE : REACH) * M.scale;
    // Nobody waves from off the edge of the picture, or from behind a house. If
    // you have veered away they wait, in case you come back or the view opens,
    // and if it does not they come again soon.
    // Turning round takes the best part of a second, and the edge of the picture
    // closes in as you run: it is where they will be when the arm goes up.
    // Run across them, and it is the edge coming to meet them that counts.
    const across = slant(), sweep = across !== 0 && w < 1.6, early = across ? 0.6 : 0;
    const near = (phase === 'stroll' || phase === 'wait') && ahead < 32;
    const framed = near && inside(L.x, L.z, 0.9) > 0.2 && inside(K.x, K.z, 0.9) > -0.2 && inside(L.x, L.z, early) > 0.3 && inSight(cam.x, cam.z, L.x, L.z, 1.0);

    // ------------------------------------------------- the Protector, and you
    const now = Math.min(Math.hypot(M.pos.x - L.x, M.pos.z - L.z), Math.hypot(M.pos.x - K.x, M.pos.z - K.z));
    const touching = Math.min(Math.hypot(P.x - L.x, P.z - L.z), Math.hypot(P.x - K.x, P.z - K.z));
    if (now < bulk + 0.6 || touching < 1.0) { hide(rand(25, 45)); return; }
    const soon = Math.min(nearest(L, M.pos.x, M.pos.z, M.vel.x, M.vel.z, 1.3), nearest(K, M.pos.x, M.pos.z, M.vel.x, M.vel.z, 1.3));
    const you = Math.min(nearest(L, P.x, P.z, state.player.vel.x, state.player.vel.z, 1.2), nearest(K, P.x, P.z, state.player.vel.x, state.player.vel.z, 1.2));
    const pressed = now < Math.max(5.5, bulk + 3.0) || soon < bulk + 1.9 || you < 1.7;
    if (pressed) {
      if (phase !== 'dodge') { phase = 'dodge'; t = 0; pickIn = 0; }
      calm = 0;
    }

    // ----------------------------------------------------------- what they do
    let jog = 0, wave = 0, joy = 0, kidWave = 0;
    if (phase === 'stroll' || phase === 'wait') {
      followIn -= dt;
      if (followIn <= 0) { followIn = 0.4; follow(w, ahead); }
    }
    if (phase === 'stroll') {
      const dx = stand.x - L.x, dz = stand.z - L.z, left = Math.hypot(dx, dz);
      // As fast as it takes to be there in time: a stroll, or a bit of a trot.
      const spare = w > 1.6 ? (ahead - meetAt(w)) / w : 9;
      pace = damp(pace, clamp(left / Math.max(0.6, spare - 0.4), WALK, 2.9), 2, dt);
      jog = clamp((pace - 1.7) / 1.1, 0, 1);
      steer(lead, left > 0.3 ? Math.atan2(dx, dz) : L.h, Math.min(pace, 0.2 + Math.sqrt(2.2 * left)), dt);
      if (tail) keepUp(dt, pace);
      const aside = (Math.abs(L.x - P.x) > 2.4 || ahead < 9) && !inBush(L.x, L.z, 0.1) && !(tail && inBush(K.x, K.z, 0.1));
      if ((sweep || (w > 1 && ahead < meetAt(w))) && framed && inside(K.x, K.z, early) > 0.5 && aside) { phase = 'turn'; t = 0; }
      else if (left < 0.22) { phase = ahead < 27 && framed ? 'turn' : 'wait'; t = 0; }
      // Something in the way that was not there when it was planned. Here will do.
      held = L.v < 0.1 ? held + dt : 0;
      if (held > 1.2) { phase = 'wait'; t = held = 0; }
    } else if (phase === 'wait') {
      // Early. Stand and look about until you are near enough to wave to.
      steer(lead, L.h, 0, dt);
      if (tail) keepUp(dt, WALK);
      if (framed && (sweep || ahead < meetAt(w) || (t > 4 && ahead < 30) || t > 14)) { phase = 'turn'; t = 0; }
      else if (t > 14) { phase = 'leave'; t = 1; pickIn = 0; if (tail) flank = side(exitH); }
    } else if (phase === 'turn' || phase === 'wave') {
      steer(lead, toCamera(L), 0, dt);
      const facing = Math.abs(wrapPi(toCamera(L) - L.h)) < 0.7;
      if (tail) {
        // He stays where the walk left him, unless that is under an elbow.
        const gx = K.x - L.x, gz = K.z - L.z;
        if (!settled) {
          if (K.v < 0.1 && L.v < 0.1 && Math.abs(gx) > 0.56) settled = true;
          const sx = L.x + dir * 0.80, sz = L.z + 0.30, ux = sx - K.x, uz = sz - K.z, u = Math.hypot(ux, uz);
          if (Math.abs(gx) > 0.60 && Math.hypot(gx, gz) < 2.4) steer(tail, toCamera(K), 0, dt);
          else { steer(tail, Math.atan2(ux, uz), Math.min(1.3, u * 2), dt); if (u < 0.12) settled = true; }
        } else steer(tail, toCamera(K), 0, dt);
        K.skip = damp(K.skip, 0, 8, dt);
        kidWave = Math.abs(wrapPi(toCamera(K) - K.h)) < 0.9 && K.v < 0.5 ? 1 : 0;
      }
      // Turned round and ready as the picture arrives; the arm waits until it has.
      if (phase === 'turn' && facing && inside(L.x, L.z) > 0.1) { phase = 'wave'; t = 0; waves++; waved = true; }
      else if (phase === 'turn' && t > 3) { phase = 'wait'; t = 0; }
      if (phase === 'wave') {
        wave = 1; joy = 1;
        if (t > waveFor || ahead < -1.5) { phase = 'leave'; t = held = 0; pickIn = 0.8; if (tail) flank = side(exitH); }
      }
    } else if (phase === 'leave') {
      pickIn -= dt;
      if (pickIn <= 0) { pickIn = 0.4; reroute(); }
      steer(lead, exitH, WALK * 1.05, dt);
      // Walked into a corner? Out again by whichever way is open, and stay on it.
      held = L.v < 0.1 ? held + dt : 0;
      if (held > 1.2) { exitH = wayOut(); if (tail) flank = side(exitH); pickIn = 1.6; held = 0; }
      if (tail) {
        // The last one still waving is always the smaller one.
        if (t < 0.7) { kidWave = 1; steer(tail, toCamera(K), 0, dt); } else keepUp(dt, WALK * 1.05);
      }
    } else if (phase === 'dodge') {
      pickIn -= dt;
      if (pickIn <= 0) { pickIn = 0.35; exitH = wayOut(); if (tail) flank = side(exitH); }
      jog = 1;
      steer(lead, exitH, JOG, dt);
      if (tail) keepUp(dt, JOG);
      calm += dt;
      if (calm > 1.1) { phase = 'leave'; t = 1; pickIn = 0; }
    }

    // ------------------------------------------------------------ and how
    for (let k = 0; k < 2; k++) {
      const f = k ? tail : lead;
      if (!f) break;
      const m = f.m;
      m.jog = damp(m.jog, jog, phase === 'dodge' ? 14 : 5, dt);
      m.wave = f === tail ? kidWave : wave;
      m.joy = damp(m.joy, f === kid && phase === 'wave' ? joy : 0, 6, dt);
      // Each waves with the arm that is not next to the other one.
      if (!f.waving) m.waveSide = f === tail || !tail ? dir : -dir;
    }
    if (phase === 'turn' || phase === 'wave' || phase === 'wait' || (phase === 'leave' && t < 0.6)) {
      lookAt(L, cam.x, cam.y - 0.5, cam.z, 1, dt);
      if (tail) lookAt(K, cam.x, cam.y - 0.5, cam.z, 1, dt);
    } else {
      // Talking as they go: one looks at the other, then at the path again.
      chatIn -= dt;
      if (chatIn <= 0) { chat = chat || !tail ? 0 : Math.random() < 0.5 ? 1 : 2; chatIn = chat ? rand(0.9, 1.8) : rand(1.2, 3); }
      if (tail) { lookAt(L, K.x, K.y + 1.1, K.z, chat === 1 ? 0.75 : 0, dt); lookAt(K, L.x, L.y + 1.7, L.z, chat === 2 ? 0.85 : 0, dt); } else lookAt(L, cam.x, cam.y, cam.z, 0, dt);
    }

    // ------------------------------------------------------- coming and going
    let show = 1;
    const quickly = now < bulk + 2.1 || touching < 1.9;           // run straight at them and they are gone before you arrive
    if (quickly) show = 0;
    // Stopped, have you, with them still away off in the haze, or with a house in
    // between? A wave from there is lost. They slip away while they are only a few
    // pixels tall, or none, and come again from close by, the way they do for
    // somebody standing still.
    if (stalled > 3 && ((ahead >= 30 && (phase === 'wait' || phase === 'stroll')) || (phase === 'wait' && t > 3 && !framed && inside(L.x, L.z) > 0.3))) { show = 0; if (fade < 0.02) { hide(0.2); return; } }
    if (age > 70 || ahead > 95) { show = 0; if (fade < 0.02) { hide(rand(15, 30)); return; } }
    fade = clamp(fade + (show ? dt / 1.1 : -dt / (quickly ? 0.12 : 0.8)), 0, 1);
    skin.uniforms.uFade.value = fade;
    // The shadow cannot dissolve, so it goes while there is still somebody there.
    grownup.mesh.castShadow = kid.mesh.castShadow = fade > 0.5;

    lead.update(dt);
    if (tail) tail.update(dt);

    const lost = outOfView(L) && (!tail || outOfView(K));
    if (inside(L.x, L.z) > 0) seenYet = true;
    unseen = lost ? unseen + dt : 0;
    if ((lost && (phase === 'leave' || phase === 'dodge')) || (unseen > 0.3 && ahead < -1) || unseen > (across * (L.x - P.x) < 0 ? 1.5 : 9)) {
      // Missed them altogether? Then it will not be so long until the next time.
      hide(waved ? rand(25, 55) : !seenYet ? rand(2, 5) : rand(8, 16));
    }
  }

  /** Which side of the grown-up the kid is on, for somebody heading that way. */
  const side = (h) => ((tail.m.x - lead.m.x) * Math.cos(h) - (tail.m.z - lead.m.z) * Math.sin(h) >= 0 ? 1 : -1);

  /** On the way out: keep going straight for as long as there is a straight. */
  function reroute() {
    const m = lead.m, eye = ctx.camera.position, you = state.player.pos;
    for (let k = 0; k < 11; k++) {
      const h = exitH + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 0.42;
      const s = Math.sin(h), c = Math.cos(h);
      if (!lineClear(m.x, m.z, m.x + s * 3.4, m.z + c * 3.4, 0.5, 5.5, k < 7)) continue;
      // Not through the lens on the way, nor past the end of your nose.
      if (k < 9 && Math.min(nearest(m, eye.x, eye.z, -s, -c, 9), nearest(m, you.x, you.z, -s, -c, 9)) < 3) continue;
      if (tail) {
        const f = side(h), x = m.x + c * f * ASIDE, z = m.z - s * f * ASIDE;
        if (!lineClear(x + s * FORE, z + c * FORE, x + s * 4, z + c * 4, 0.42, 5.5, false)) continue;
        flank = f;
      }
      exitH = h;
      return;
    }
  }

  const NONE = {};

  return {
    group, update,
    reset() { hide(0); nextAt = rand(12, 19); wasPlaying = false; run.x = run.z = drift = 0; waves = visits = 0; },
    /**
     * Have them come now. { who: 'both' | 'grownup' | 'kid', side: 1 | -1,
     * stand: {x, z}, from: {x, z} }, all optional. False if there was no way.
     */
    visit(opts) {
      if (state.phase !== 'playing') return false;
      if (phase !== 'away') hide(0);
      return plan(opts || NONE);
    },
    /** Is either of them within r metres of a point? The hazards ask this before
     *  they drop a rock: not on these two, nor anywhere it could startle them. */
    near(x, z, r) {
      if (phase === 'away') return false;
      return Math.hypot(lead.m.x - x, lead.m.z - z) < r || (tail !== null && Math.hypot(tail.m.x - x, tail.m.z - z) < r);
    },
    /** Plain numbers for the suites. */
    info() {
      const one = (f) => ({ visible: group.visible && f.mesh.visible, x: f.m.x, y: f.m.y, z: f.m.z, h: f.m.h, v: f.m.v, waving: f.waving, jog: f.m.jog, bounce: f.m.joy });
      return {
        active: phase !== 'away', phase, t, age, fade, visits, waves, nextAt, dir,
        who: phase === 'away' ? null : tail ? 'both' : lead.kind,
        stand: { ...stand }, from: { ...from }, exitH,
        grownup: one(grownup), kid: one(kid),
        meshes: (grownup.mesh.visible ? 1 : 0) + (kid.mesh.visible ? 1 : 0),
        triangles: grownup.triangles + kid.triangles, shadowTriangles: grownup.shadowTriangles + kid.shadowTriangles,
      };
    },
    /** The two of them and the dissolve, for a picture studio. */
    people: { grownup, kid, fade: skin.uniforms.uFade },
  };
}
