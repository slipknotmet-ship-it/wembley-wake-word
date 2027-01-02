import * as THREE from 'three';
import { CONFIG, levelIndexForScore } from './config.js';

/**
 * The single mutable game state object. Modules read and write this directly;
 * nothing here is ever reassigned, only mutated, so every module can hold a
 * reference from startup to shutdown.
 */
export const state = {
  phase: 'menu',        // 'menu' | 'playing' | 'falling' | 'dead' | 'won'
  held: false,          // paused: still 'playing', but nothing is stepped (ui/pause.js)
  time: 0,              // seconds since the current run started
  dt: 0,                // last frame delta, already clamped
  score: 0,
  best: 0,
  levelIndex: 0,
  level: CONFIG.levels[0],
  dread: 0,             // 0..1, smoothed toward level.dread

  player: {
    pos: new THREE.Vector3(0, CONFIG.player.spawnHeight, 0),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: 0,             // facing, radians
    grounded: false,
    groundY: 0,
    pinch: 0,           // 0..1 claw closure: 0 = neutral, 1 = thumb meets index
    /** 1 while riding a boat, 0 otherwise. */
    boat: 0,
    /** Hull left, 1 -> 0, draining only while aboard. */
    hull: 0,
    /** 1 at the wheel of a car, 0 otherwise. entities/car.js writes all three. */
    car: 0,
    /** What the car has left, 1 -> 0: fuel, and what each crash takes. */
    fuel: 0,
    /** Forward speed of the car, m/s; negative in reverse. */
    carSpeed: 0,
    /** 0 on land, 1 in open water. Published for the HUD and the suites. */
    wet: 0,
    /** On a frozen lake (core/glide.js). `ice` is how much of it is underfoot, 0..1;
     *  `skates` how far they are on, and from a half you are skating; `edge` how hard
     *  you lean on them, - left .. + right; `stop` the blades turned across, 0..1. */
    ice: 0, skates: 0, edge: 0, stop: 0,
    reach: 0,           // 0..1 anticipation as an emeem comes into claw range
    /**
     * Nearest live emeem, written by entities/emeem.js every frame and read by
     * entities/player.js to drive the reach-and-grab. emeem.js owns the search
     * because it is already iterating the pool for the pickup test, so this
     * costs nothing extra.
     */
    /**
     * World position of the pincer itself - roughly where the thumb and index
     * tips meet, in front of the hand. entities/emeem.js magnets toward THIS
     * rather than the player origin, so an emeem flies into the claw instead of
     * to the middle of the palm. Written by entities/player.js every frame.
     */
    grabPoint: new THREE.Vector3(),
    nearestEmeem: new THREE.Vector3(),
    nearestEmeemDist: Infinity,
    hasNearestEmeem: false,
    distanceRun: 0,
  },

  monster: {
    pos: new THREE.Vector3(0, 0, -CONFIG.monster.spawnDistance),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    speed: CONFIG.monster.baseSpeed,
    scale: CONFIG.monster.baseScale,
    distanceToPlayer: CONFIG.monster.spawnDistance,
    // Which shoulder it comes over this run: -1 left, +1 right. Rolled by
    // monster.js. Present here so it exists before the first roll - a test
    // reading it on the start card must not see undefined.
    entranceSide: 1,
    /** 0 on land, 1 in open water. Written by monster.js's physics step and
     *  read by its visual step, so the swim POSE and the swim SLOW are the
     *  same number and cannot drift apart. */
    wet: 0,
    /**
     * Seconds of golden-emeem slow remaining. RESTARTED by a second pickup, not
     * extended: taking one with 5.9s left gives 6.0s, never 11.9s.
     */
    slowT: 0,
    /** Seconds left stopped dead, by a shield or a falling rock. While it runs
     *  the Protector cannot steer, chase or catch. */
    stunT: 0,
    /** The shove that came with it, m/s. Decays inside monster.js. */
    knockX: 0,
    knockZ: 0,
    /** On a frozen lake: how far his feet have gone where he did not mean them to,
     *  0..1, and the seconds left of sitting on his behind and getting up again. */
    slip: 0,
    sitT: 0,
    /** Seconds since a stone put him on his back, 0 when none has. While he is down. */
    bonkT: 0,
    proximity: 0,       // 0 = far away, 1 = right on top of you
  },

  /** Written by ui/touch.js every frame, read by entities/player.js. */
  input: {
    x: 0,               // -1 (left) .. 1 (right), camera-relative strafe
    z: 0,               // -1 (back)  .. 1 (forward)
    jump: false,        // held
    jumpPressed: false, // edge, cleared by the player controller each frame
  },

  camera: {
    yaw: 0,
    shake: 0,
    /** 0..1, how far the chase camera stands off for a driver to see ahead. */
    pull: 0,
    /** Seconds left in which it stands further back, to show him on his behind. */
    show: 0,
  },

  /**
   * WHERE THIS RUN STARTS. Endless starts at the origin, a campaign level starts
   * inside the biome it is set in. Written before resetState() and NOT cleared
   * by it: it is a property of the level, not of the run.
   */
  spawn: { x: 0, z: 0 },

  /**
   * SKY AND WEATHER for this run, read by engine/ and world/ every frame.
   * Same lifetime as `spawn`. `weather`: 'clear' | 'rain' | 'snow' | 'fog',
   * `time`: 'day' | 'dusk' | 'night' | 'dawn'. A level names one of each. Endless
   * says 'seasons', and then both come out of the distance: core/seasons.js.
   */
  env: { weather: 'seasons', time: 'day' },

  /** 'endless' | 'campaign'. Same lifetime as `spawn`. */
  mode: 'endless',

  // --- campaign (core/campaign.js) -----------------------------------------
  /**
   * THREAT CURVE for this run: which tier it starts on, the highest it may
   * reach, and a scale on the Protector's speed. Same lifetime as `spawn`. The
   * values here are "no change at all", which is what endless runs on.
   */
  threat: { start: 0, cap: 99, speed: 1 },

  /**
   * THE HAND'S LOOK, chosen on the Hand page and unlocked with stars. `tint` is
   * a colour to multiply the skin by; `roughness` replaces the skin's own, and
   * null means leave it as it is.
   */
  cosmetic: { id: 'default', tint: 0xffffff, roughness: null, stone: 0, metal: 0 },
  // --- end campaign --------------------------------------------------------

  /**
   * POWER-UPS IN EFFECT (entities/pickups.js). Plain numbers, reset every run.
   * `shield` is a count (0 or 1); the rest are seconds remaining, RESTARTED by
   * a second pickup rather than extended, the same rule the golden emeem has.
   */
  power: {
    shield: 0, boostT: 0, magnetT: 0, decoyT: 0, hourT: 0,
    /** Where the decoy lantern was dropped. Means nothing while decoyT is 0. */
    decoyX: 0, decoyZ: 0,
  },

  /**
   * Which power-ups may appear BY THEMSELVES: null for all, or a Set of kinds
   * (an empty Set for none). Same lifetime as `spawn` - a level sets it.
   */
  pickups: { enabled: null },

  /**
   * HAZARDS (entities/hazards.js).
   *
   * `enabled`: null for all of them (an endless run then introduces each at its
   * own threat tier), or a Set drawn from 'thorns' 'mud' 'quicksand' 'rocks'
   * 'vents'. Same lifetime as `spawn` - a level sets it, a restart keeps it.
   *
   * Everything else is written by hazards.js every frame and reset every run.
   */
  hazards: {
    enabled: null,
    playerMul: 1,       // pace of the hand in whatever it is standing in
    monsterMul: 1,      // ditto the Protector
    sink: 0,            // 0..1, how far the quicksand has you
    inside: '',         // the kind the hand is standing in, or ''
  },

  stats: { emeems: 0, jumps: 0, runTime: 0 },
};

// --- campaign: the ladder a run climbs ---------------------------------------
/** CONFIG.levels itself whenever nothing scales it, so endless reads the very
 *  same objects it always has. */
let ladder = CONFIG.levels;

function buildLadder() {
  const k = state.threat.speed;
  ladder = k === 1 ? CONFIG.levels : CONFIG.levels.map((l) => ({ ...l, speed: l.speed * k }));
}

/** The tier a score puts you on, given where this run starts and stops. */
function tierForScore(score) {
  const t = state.threat;
  return Math.min(CONFIG.levels.length - 1, t.cap, t.start + levelIndexForScore(score));
}
// --- end campaign ------------------------------------------------------------

/** Resets everything for a fresh run. Called on start and on restart. */
export function resetState() {
  state.phase = 'playing';
  state.time = 0;
  state.score = 0;
  buildLadder();
  state.levelIndex = tierForScore(0);
  state.level = ladder[state.levelIndex];
  state.dread = 0;

  state.player.pos.set(state.spawn.x, CONFIG.player.spawnHeight, state.spawn.z);
  state.player.vel.set(0, 0, 0);
  state.player.yaw = 0;
  state.player.grounded = false;
  state.player.groundY = 0;
  state.player.pinch = 0;
  state.player.reach = 0;
  state.player.grabPoint.set(0, 0, 0);
  state.player.boat = 0;
  state.player.hull = 0;
  state.player.car = 0;
  state.player.fuel = 0;
  state.player.carSpeed = 0;
  state.camera.pull = state.camera.show = 0;
  state.player.wet = 0;
  state.player.ice = state.player.skates = state.player.edge = state.player.stop = 0;
  state.player.nearestEmeem.set(0, 0, 0);
  state.player.nearestEmeemDist = Infinity;
  state.player.hasNearestEmeem = false;
  state.player.distanceRun = 0;

  state.monster.pos.set(state.spawn.x, 0, state.spawn.z - CONFIG.monster.spawnDistance);
  state.monster.vel.set(0, 0, 0);
  state.monster.yaw = 0;
  state.monster.speed = CONFIG.monster.baseSpeed;
  state.monster.scale = CONFIG.monster.baseScale;
  state.monster.distanceToPlayer = CONFIG.monster.spawnDistance;
  state.monster.entranceSide = 1;
  state.monster.slowT = 0;
  state.monster.stunT = 0;
  state.monster.knockX = 0;
  state.monster.knockZ = 0;
  state.monster.wet = 0;
  state.monster.slip = state.monster.sitT = state.monster.bonkT = 0;
  state.monster.proximity = 0;

  state.power.shield = 0;
  state.power.boostT = 0;
  state.power.magnetT = 0;
  state.power.decoyT = 0;
  state.power.hourT = 0;
  state.power.decoyX = 0;
  state.power.decoyZ = 0;
  // NOT hazards.enabled: which hazards a level has is the level's business.
  state.hazards.playerMul = 1;
  state.hazards.monsterMul = 1;
  state.hazards.sink = 0;
  state.hazards.inside = '';

  state.input.x = 0;
  state.input.z = 0;
  state.input.jump = false;
  state.input.jumpPressed = false;

  state.camera.yaw = 0;
  state.camera.shake = 0;

  state.stats.emeems = 0;
  state.stats.jumps = 0;
  state.stats.runTime = 0;
}

/**
 * Adds to the score and promotes the threat level if a threshold was crossed.
 * Emits 'levelup' on the bus when the tier changes.
 */
export function addScore(bus, amount = 1) {
  const before = state.score;
  // Never below zero. An amaam costs you 2, and a score that can go negative
  // would put the threat ladder into an index it has no entry for - and, worse,
  // would let a player who is already losing get quietly punished twice.
  state.score = Math.max(0, state.score + amount);
  const gained = state.score - before;

  const idx = tierForScore(state.score);
  if (idx !== state.levelIndex) {
    const rose = idx > state.levelIndex;
    state.levelIndex = idx;
    state.level = ladder[idx];
    // Only announce an ESCALATION. Dropping a tier by eating amaams should not
    // fire the "it is getting angrier" banner, and the Protector easing back
    // down is a reward, not an event.
    if (rose) bus.emit('levelup', { index: idx, level: state.level });
  }
  return gained;
}
