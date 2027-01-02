import * as THREE from 'three';
import { CONFIG } from './core/config.js';
import { state, resetState, addScore } from './core/state.js';
import { createBus } from './core/bus.js';
import { createRenderer } from './engine/renderer.js';
import { loadAssets } from './engine/assets.js';
import { TIERS, STUDIO, chip, grade, isComputer, pickTier, createGovernor } from './engine/quality.js';
import { loadHandModel } from './engine/handAsset.js';
import { createWorld } from './world/world.js';
import { FIELD, FIELD_PARS, LIE } from './world/ground.js';
import { LYING_PARS } from './engine/field.js';
import { biomeMix, inFallsVoid } from './world/biome.js';
import { WAY_PARS } from './world/way.js';
import { BUILD, WIND_PARS, giveLeaf } from './engine/matter.js';
import { createPlayer } from './entities/player.js';
import { createEmeems } from './entities/emeem.js';
import { createMonster } from './entities/monster.js';
import { createBoats } from './entities/boat.js';
import { createCars } from './entities/car.js';           // [cars]
import { loadCarModel } from './entities/carAsset.js';   // [cars]
import { createSkates } from './entities/skates.js';      // [ice]
import { createFalls } from './entities/falls.js';
import { createFriends } from './entities/friends.js';
import { detailFor, loadPeople } from './entities/friendsBody.js';
import { createPickups, loadPickupAssets } from './entities/pickups.js';   // [pickups/hazards]
import { createHazards } from './entities/hazards.js';   // [pickups/hazards]
import { createPowerbar } from './ui/powerbar.js';       // [pickups/hazards]
import { createTouchControls } from './ui/touch.js';
import { createHUD } from './ui/hud.js';
import { createSave } from './core/save.js';
import { createCampaign } from './core/campaign.js';
import { startFrom, SEASONS } from './core/seasons.js';  // ?start=ice, ?start=snow
import { createLevelsUI } from './ui/levels.js';
import { createPause } from './ui/pause.js';
import { createLearn } from './learn/play.js';           // [learn]
import { createAudio } from './audio/sfx.js';

const canvas = document.getElementById('game-canvas');
const uiRoot = document.getElementById('ui-root');

/**
 * Three.js needs WebGL2. Every phone that matters has it - Android since 2017,
 * iOS since 15 in 2021 - but a device without it would otherwise render a black
 * screen and an error only a developer would ever see. Say so in words instead.
 */
function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}
if (!hasWebGL2()) {
  document.getElementById('loading')?.remove();
  uiRoot.innerHTML =
    '<div style="position:fixed;inset:0;display:grid;place-content:center;gap:10px;' +
    'text-align:center;padding:28px;background:#0b0510;color:#f2c4b3;' +
    'font:600 17px/1.5 system-ui,-apple-system,sans-serif">' +
    '<div style="font-size:34px">\u{1F90F}</div>' +
    '<div>Emeem needs WebGL2, which this browser does not support.</div>' +
    '<div style="opacity:.62;font-weight:500;font-size:14px">' +
    'On iPhone that means iOS 15 or newer; on Android, Chrome or Firefox.</div></div>';
  throw new Error('WebGL2 unavailable');
}

// ---------------------------------------------------------------- bootstrap
const bus = createBus();
const quality = pickTier();
/** On the start screen, by the number of the update: how good a picture this device gets. */
function showTier(level) {
  const at = document.getElementById('edition');
  if (!at) return;
  at.querySelectorAll('#tier, small').forEach((e) => e.remove());
  // Four, as most devices can reach; the fifth is there on the computers that have it.
  const n = Math.max(4, quality.level + 1);
  const bars = TIERS.slice(0, n).map((_, i) => `<i${i <= level ? ' class="on"' : ''} style="height:${Math.round(100 * (i + 1) / n)}%"></i>`).join('');
  at.insertAdjacentHTML('afterbegin', `<b id="tier"><span class="bars">${bars}</span>${TIERS[level].name} graphics</b>`);
  // It began higher: whoever reads this should know that it was not chosen for them.
  if (level < quality.level) at.insertAdjacentHTML('beforeend', `<small>Turned down from ${TIERS[quality.level].name} to keep it smooth</small>`);
}
showTier(quality.level);
if (quality.level === STUDIO) {
  try { BUILD.text = await import('./engine/studio/shaders.js'); } catch (e) { console.warn('shaders:', e && e.message); }
}
const engine = createRenderer(canvas, quality);

// ------------------------------------------------------------------ loading
// The card is in index.html, so it is on screen before any of this script is.
const loader = document.getElementById('loading');
const loaderBar = document.getElementById('loading-bar');
let assets;
try {
  assets = await loadAssets({
    renderer: engine.renderer,
    maxTexture: TIERS[quality.level].maxTexture,
    maxProp: TIERS[quality.level].maxProp,
    studio: quality.level === STUDIO,
    extra: [loadHandModel(), loadPickupAssets(), loadCarModel(grade(quality.level)), loadPeople({ detail: detailFor(grade(quality.level)), renderer: engine.renderer })],
    onProgress: (f) => { if (loaderBar) loaderBar.style.transform = `scaleX(${f.toFixed(3)})`; },
  });
} catch (e) {
  if (loader) loader.classList.add('failed');   // index.html wires its button
  throw e;
}
[assets.handGltf] = assets.extras;
engine.setSky(assets);

/**
 * The context object handed to every module. Modules must not replace any of
 * these references, only read them and mutate `state`.
 */
const ctx = {
  THREE,
  CONFIG,
  state,
  bus,
  scene: engine.scene,
  camera: engine.camera,
  renderer: engine.renderer,
  engine,
  assets,
  world: null,
  audio: null,
  addScore: (n) => addScore(bus, n),
};

ctx.audio = createAudio(ctx);
ctx.world = createWorld(ctx);
// And it is lit for a large screen in a room, not for a phone held in the sun.
if (engine.studio) {
  try { engine.relight((await import('./engine/studio/light.js')).createLight()); } catch (e) { console.warn('light:', e && e.message); }
}
/** At studio there is more on the ground and it goes on for longer, once there is room for it. */
let strew = () => {};
if (engine.studio) {
  try {
    (await import('./engine/studio/undergrowth.js')).makeRoom(THREE, ctx.world.litter, engine);
    strew = () => { if (engine.studio) ctx.world.litter.setDetail(engine.level, TIERS[STUDIO].strewn); };
    strew();
  } catch (e) { console.warn('undergrowth:', e && e.message); }
  try { ctx.meadow = (await import('./engine/studio/meadow.js')).createMeadow(ctx, { THREE, FIELD, FIELD_PARS, WAY_PARS, LYING_PARS, LIE, WIND_PARS, giveLeaf, biomeMix, inFallsVoid }); } catch (e) { console.warn('meadow:', e && e.message); }
}
const player = createPlayer(ctx);
const emeems = createEmeems(ctx);
const monster = createMonster(ctx);
// Two people out for a walk. In the world group, so a cutscene hides them too.
const friends = createFriends(ctx);
ctx.world.group.add(friends.group);
ctx.friends = friends;
// Boats share barkMaterial so they cost no new material; three meshes, three
// draw calls, and they are only visible near a lake.
const boats = createBoats(ctx);
ctx.world.group.add(boats.group);
ctx.boats = boats;
// [ice] On a frozen lake there are skates where the canoes would be.
const skates = createSkates(ctx, player.hand);
ctx.world.group.add(skates.group);
ctx.skates = skates;
// [cars] Parked down every city street. Driven from inside player.fixedUpdate.
const cars = createCars(ctx);
ctx.world.group.add(cars.group);
ctx.cars = cars;
// The waterfall's diorama sits in the SCENE, not in the world group - the world
// group is what gets hidden while the cutscene is running.
const falls = createFalls(ctx);
engine.scene.add(falls.group);
engine.scene.add(falls.bankGroup);
engine.scene.add(falls.wreck.group);
engine.scene.add(falls.wash);
ctx.falls = falls;
// --- campaign: before the HUD, which asks it what to write on the start card.
ctx.save = createSave();
ctx.campaign = createCampaign(ctx);

// [pickups/hazards] Both add their own group to the scene, and each looks the
// other up on ctx so neither ever lands on top of the other.
const pickups = createPickups(ctx);
ctx.pickups = pickups;
const hazards = createHazards(ctx);
ctx.hazards = hazards;
const hud = createHUD(uiRoot, ctx);
const powerbar = createPowerbar(uiRoot, ctx);              // [pickups/hazards]
const touch = createTouchControls(uiRoot, ctx);
const levels = createLevelsUI(uiRoot, ctx);
const pause = createPause(uiRoot, ctx);
// [learn] Last, and before the events below: when a run of another kind begins it
// has to have put everything back before the handlers in here read it.
const learn = ctx.learn = createLearn(ctx, { uiRoot, emeems, monster, cars, startRun });

/**
 * Seconds the death camera gets to itself before the game-over card lands.
 *
 * The swing itself is done inside a second (DEATH_LERP 3.2 is 91% by 0.7s), so
 * this is not the move - it is the beat after it, where the thing that just
 * caught you is on screen and nothing else is. Asked for at three seconds, and
 * three is right: the card is what ends the moment, so putting it up early is
 * the same as not taking the shot.
 */
const DEATH_CAM_SECONDS = 3.0;

// ------------------------------------------------------------------- events
bus.on('collect', (e) => {
  ctx.audio.collect(e);
  // Count what you CAUGHT, not what you touched. An amaam is a penalty and a
  // golden is worth nothing; neither must inflate the run summary. A golden
  // falls out for free here - its points are 0, so `points > 0` is false.
  if (!e || typeof e.points !== 'number' || e.points > 0) state.stats.emeems++;

  // A golden emeem RESTARTS the slow rather than extending it: taking one with
  // 5.9s still on the clock gives 6.0s, never 11.9s. That is the whole rule,
  // and an assignment rather than a `+=` is the whole implementation.
  if (e && e.kind === 'golden') {
    const was = state.monster.slowT;
    state.monster.slowT = CONFIG.emeem.kinds.golden.slowTime;
    state.stats.goldens = (state.stats.goldens || 0) + 1;
    bus.emit('slow', { seconds: state.monster.slowT, refreshed: was > 0 });
  }
});
bus.on('jump', (e) => { ctx.audio.jump(e); state.stats.jumps++; });
bus.on('land', (e) => ctx.audio.land(e));
bus.on('roar', (e) => ctx.audio.roar(e));
bus.on('levelup', (e) => { ctx.audio.levelup(e); bus.emit('shake', { amount: 0.7 }); });
bus.on('shake', (e) => { state.camera.shake = Math.min(1.6, state.camera.shake + (e?.amount ?? 0.4)); });

/** The best before this run began: beating it is a record, matching it is not. */
let bestBefore = 0;
/**
 * Kept as it happens: closing the page is as common an ending as being caught.
 * The record is endless's own. A campaign level can start on a high tier and
 * stop at a target, so its score says nothing about how good a run was.
 */
function keepBest() {
  if (state.mode === 'campaign' || state.score <= state.best) return;
  state.best = state.score;
  ctx.save.setBest(state.best);
}

// [pickups/hazards] Existing sounds for the new events, and a jolt where the
// Protector is thrown back.
bus.on('powerup', () => ctx.audio.collect({ kind: 'runner', points: 0 }));
bus.on('quest', () => ctx.audio.collect({ kind: 'runner', points: 0 }));
bus.on('shieldbreak', () => {
  ctx.audio.land({ impact: 30 });
  bus.emit('shake', { amount: 0.9 });
});
bus.on('bonk', () => {
  ctx.audio.land({ impact: 30 });
  bus.emit('shake', { amount: 0.45 });
});
bus.on('hazard', (e) => {
  if (!e || e.target !== 'player') return;
  if (e.kind === 'vents') ctx.audio.jump();
  else if (e.kind === 'rocks') { if (!e.shield) ctx.audio.land({ impact: 26 }); }     // a shield breaking has its own
  else if (e.points < 0) ctx.audio.collect({ kind: 'amaam', points: e.points });
});

bus.on('caught', () => {
  if (state.phase !== 'playing') return;
  state.phase = 'dead';
  keepBest();
  ctx.audio.caught();
  bus.emit('shake', { amount: 1.6 });
  // Swing the camera onto the kill, and hold the card back until it lands.
  // The whole point of the shot is the face, and a full-screen scrim over it
  // is the same as not having taken it.
  engine.deathCamera();
  hud.showGameOver(state.score, state.best, DEATH_CAM_SECONDS, state.mode !== 'campaign' && state.score > bestBefore);
});

function startRun() {
  resetState();
  bestBefore = state.best;
  ctx.audio.resume();
  ctx.world.reset();
  boats.reset();
  skates.reset();      // [ice]
  falls.reset();
  cars.reset();        // [cars] after the falls, which decide whether you may see the city
  player.reset();
  // monster.reset() BEFORE emeems.reset(). resetState() parks the monster at
  // -spawnDistance, but reset() is what actually puts it BEHIND the player at
  // +spawnDistance - so seeding the field first tested the "no bait in its
  // jaws" keep-out against a mirror image of where it really is, punching a
  // dead zone ahead of the player and occasionally seeding an emeem directly
  // underneath the Protector.
  monster.reset();
  cars.scan();         // [cars] parked before anything is laid out round them
  // [pickups/hazards] After the world and the player: both place things on the
  // ground around where the run starts. Pickups first, so hazards keep clear.
  pickups.reset();
  hazards.reset();
  emeems.reset();
  friends.reset();
  engine.reset();
  hud.hideOverlays();
  // --- campaign: last, when the world it puts things into is standing.
  if (state.mode === 'learn') learn.onRunStart();          // [learn]
  else ctx.campaign.onRunStart();
}
// 'start' is always a fresh ENDLESS run; 'restart' is another go at whatever you
// were just playing, which is also how the campaign starts a level.
bus.on('start', () => {
  ctx.campaign.leave();
  // The sky is the road's own, whatever was played before and however it was left.
  state.env.weather = SEASONS; state.env.time = 'day';
  startFrom(location.search, state.spawn);
  startRun();
});
bus.on('restart', startRun);

// --- campaign ---------------------------------------------------------------
bus.on('missionfailed', (e) => {
  // Being caught already has its card, from the handler above. Any other way of
  // losing has no kill to look at, so its card only waits for the world to stop.
  if (e.reason !== 'caught') hud.showGameOver(state.score, state.best, 0.9);
});
bus.on('nav', (e) => {
  hud.hideOverlays();
  if (e.to !== 'menu') return;
  // Coming back from a run, put the title shot back: spawn, daylight, and him a
  // long way off, instead of a menu over the spot where you just died.
  if (state.phase !== 'menu') { ctx.campaign.leave(); startRun(); state.phase = 'menu'; }
  hud.showStart();
});
// --- end campaign -----------------------------------------------------------

state.best = ctx.save.data.best;

// --------------------------------------------------------------- main loop
const governor = createGovernor(quality, (level) => {
  showTier(level);
  engine.setTier(level);
  ctx.world.setGrass(TIERS[level].grass);
  strew();
  ctx.world.refreshProps();
}, { count: () => engine.scaleSteps, set: (i) => engine.setScaleStep(i), across: (i) => engine.scaleAcross(i) });
let last = performance.now();
let acc = 0;
let wasCinema = false;
let wasMenu = true;
let cinemaAt = 0;
/** A tap cuts the waterfall short, but not the tap that was already steering you over it. */
function skipFalls() {
  if (state.phase === 'falling' && !pause.held && performance.now() - cinemaAt > 700) falls.skip();
}
window.addEventListener('pointerdown', skipFalls);
window.addEventListener('keydown', (e) => {
  if (!e.repeat && (e.code === 'Space' || e.code === 'Enter')) skipFalls();
});

/**
 * On a phone the browser's own bars take a fifth of a sideways screen. Asked for
 * on the tap that starts a run, because a browser only allows it on a tap; and
 * nothing depends on the answer, because an iPhone always says no.
 */
function fillScreen() {
  const root = document.documentElement;
  if (!window.matchMedia('(pointer: coarse)').matches || document.fullscreenElement || !root.requestFullscreen) return;
  try {
    Promise.resolve(root.requestFullscreen({ navigationUI: 'hide' }))
      .then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'))
      .catch(() => {});
  } catch { /* not allowed here, and that is fine */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') ctx.campaign.keep();
});

bus.on('start', fillScreen);
bus.on('restart', fillScreen);
const FIXED = 1 / 120; // fixed-step physics so collisions stay stable

function frame(now) {
  requestAnimationFrame(frame);

  let dt = (now - last) / 1000;
  last = now;
  pause.update(now);
  if (pause.held) {
    // Still drawn: turning the phone or resizing the window empties the canvas.
    state.dt = 0;
    engine.render();
    return;
  }
  if (state.phase === 'playing') governor.sample(dt * 1000);
  if (!Number.isFinite(dt) || dt < 0) dt = 0;
  dt = Math.min(dt, CONFIG.render.maxDelta);
  state.dt = dt;

  // Exactly ONCE per frame, before the phase branch. It owns the smoothing of
  // state.dread and both the world and the emeems tint themselves from that,
  // so it must lead them - and an earlier arrangement called it inside the
  // branch AND again below, which on the frame you died ran it twice: two
  // camera lerp steps, two dread steps, and the death shake decayed before it
  // was ever drawn.
  engine.update(dt, ctx);

  // THE WATERFALL owns the clock while it runs. It returns a time scale, and
  // that scale is applied to `dt` for the whole rest of the frame - the hand's
  // own animation, the mist, the camera easing - because a fall that is the
  // only slow thing on screen does not read as slow motion, it reads as lag.
  const timeScale = falls.update(dt, ctx);
  if (timeScale !== 1) dt *= timeScale;
  const cinema = state.phase === 'falling';
  if (cinema !== wasCinema) {
    wasCinema = cinema;
    cinemaAt = now;
    document.body.classList.toggle('cinema', cinema);
    document.body.classList.toggle('skippable', cinema && falls.canSkip());
  }
  const menu = state.phase === 'menu';
  if (menu !== wasMenu) { wasMenu = menu; document.body.classList.toggle('playing', !menu); }   // index.html asks
  state.dt = dt;

  if (state.phase === 'playing') {
    state.time += dt;
    state.stats.runTime = state.time;

    // Fixed-step the things that can tunnel; variable-step the cosmetics.
    acc = Math.min(acc + dt, 0.25);
    while (acc >= FIXED) {
      player.fixedUpdate(FIXED, ctx);
      monster.fixedUpdate(FIXED, ctx);
      acc -= FIXED;
      // The Protector can catch you INSIDE this loop. Stop the moment it does,
      // or the rest of the frame keeps simulating a run that is already over:
      // you could take an emeem on the frame you died, arriving after the death
      // card had been built from the old score - so the point you died for was
      // dropped from the card and from the best written to localStorage, and a
      // level-up banner could ghost across the game-over scrim.
      if (state.phase !== 'playing') break;
    }
    ctx.world.update(dt, ctx);
    // BEFORE the emeems and the hand: while aboard the boat owns the player's
    // XZ, and everything downstream reads that position.
    boats.update(dt, ctx);
    // [pickups/hazards] After the boats, which own the position while aboard,
    // and before the emeems, which read the magnet clock this one runs.
    pickups.update(dt, ctx);
    hazards.update(dt, ctx);
    if (state.mode === 'learn') learn.update(dt);          // [learn] signs in place of the field
    else emeems.update(dt, ctx);
    keepBest();
    // --- campaign: after everything that can move, score or collect.
    ctx.campaign.update(dt);
  } else if (falls.ashore()) {
    ctx.world.update(dt, ctx);      // the beach you wake up on is there to be looked at
  } else if ((state.phase === 'won' || (state.phase === 'dead' && ctx.campaign.reason === 'time')) && !state.player.boat) {
    // --- campaign: WON, or out of time. Nothing that hunts, drifts or counts is stepped, but
    // the hand is: frozen where it stood it can be a metre up in mid-jump, and
    // half a second of nobody steering puts it down and brings it to a stop.
    state.input.x = 0;
    state.input.z = 0;
    state.input.jump = false;
    state.input.jumpPressed = false;
    acc = Math.min(acc + dt, 0.25);
    while (acc >= FIXED) { player.fixedUpdate(FIXED, ctx); acc -= FIXED; }
  }

  ctx.world.animate(dt, state);
  cars.update(dt, acc);     // [cars] before the hand, which sits in one
  player.update(dt, ctx);
  skates.update(dt);       // [ice] after the hand, which has them on
  monster.update(dt, ctx);
  if (state.mode !== 'learn') friends.update(dt, ctx);
  // Pickup flashes and the crush animation have to keep playing after a death,
  // or the last emeem you dived for hangs frozen mid-burst behind the game-over
  // card until you restart.
  if (state.phase !== 'playing') {
    pickups.update(dt, ctx);                               // [pickups/hazards]
    hazards.update(dt, ctx);                               // [pickups/hazards]
    emeems.update(dt, ctx);
  }
  hud.update(dt, ctx);
  levels.update();
  learn.late(dt);                                          // [learn]
  powerbar.update(dt, ctx);                                // [pickups/hazards]
  ctx.audio.update(dt, ctx);

  engine.render();
}

// Two keys for looking at the picture, on computers: F is a counter, G saves what
// is on screen. What is behind them is only fetched when one of them is pressed.
if (isComputer()) {
  let meter = null;
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || (e.code !== 'KeyF' && e.code !== 'KeyG')) return;
    meter = meter || import('./engine/studio/meter.js').then((m) => m.createMeter(ctx, { quality, governor, names: TIERS.map((t) => t.name), chip: chip() }));
    meter.then((m) => (e.code === 'KeyF' ? m.toggle() : m.picture())).catch((err) => { meter = null; console.warn('meter:', err && err.message); });
  });
}

// Phones take the graphics chip away from pages in the background, and give it
// back empty. Everything on it came over the network, so start again from there.
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
window.addEventListener('resize', () => engine.resize());
engine.resize();
// Build every shader now, behind the loading card. Left to itself WebGL builds
// each one the first time it is needed, which on a phone is a visible hitch the
// first time you meet a log, a barrier or the lake.
const swatches = emeems.swatches();
engine.scene.add(swatches);
try { await engine.renderer.compileAsync(engine.scene, engine.camera); } catch { /* it will compile as it goes */ }
engine.scene.remove(swatches);
try { await engine.warm(); } catch { /* a rehearsal: the card must lift whatever happens in it */ }
last = performance.now();
hud.showStart();
if (loader) { loader.classList.add('done'); setTimeout(() => loader.remove(), 700); }
requestAnimationFrame(frame);

// Expose a tiny handle for the automated smoke test / manual debugging.
window.__EMEEM__ = {
  ctx, state, bus, startRun, engine, world: ctx.world, player, monster, emeems, boats, falls, friends, touch, CONFIG,
  campaign: ctx.campaign, levels, pickups, hazards, pause, cars, learn,
};
