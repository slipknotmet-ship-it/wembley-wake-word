/**
 * Headless playtest for Emeem.
 *
 * Boots the built game in Chromium with software WebGL, drives it with the
 * keyboard fallback, and asserts that the game actually simulates: score goes
 * up, the monster closes in, no console errors, no NaN in the state.
 *
 * Usage: node tools/smoke.mjs [--url http://localhost:4173] [--headed]
 */
import { chromium } from 'playwright';
import { mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const URL = arg('--url', 'http://localhost:4173/');
const SHOTS = resolve(arg('--shots', 'shots'));
mkdirSync(SHOTS, { recursive: true });

// Galaxy S25 Ultra in landscape: ~1040x480 CSS px at DPR 3.
const PHONE = { width: 1040, height: 480, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const check = (label, cond, detail = '') => {
  console.log(`${cond ? '  PASS' : '  FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(`${label}${detail ? ': ' + detail : ''}`);
};

// This sandbox ships a pinned Chromium that may not match the npm playwright
// build number, so use it directly when it is there instead of downloading.
const PINNED = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  headless: !args.includes('--headed'),
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--no-sandbox',
  ],
});
const page = await browser.newPage({ viewport: PHONE, deviceScaleFactor: 3 });

const errors = [];
const warnings = [];
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error') errors.push(t);
  else if (m.type() === 'warning') warnings.push(t);
});
page.on('pageerror', (e) => errors.push('pageerror: ' + (e?.stack || e?.message || String(e))));

console.log(`\nEMEEM smoke test -> ${URL}\n`);
await page.goto(URL, { waitUntil: 'load', timeout: 120000 });

// ---------------------------------------------------------------- boot
await page.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 240000 })
  .catch(() => { throw new Error('window.__EMEEM__ never appeared - the module graph failed to load. Console:\n' + errors.join('\n')); });

// Pin the Protector's entrance side. It is a coin flip in the real game, and
// the scripted bot below walks a FIXED path - so whether that path runs toward
// the creature or away from it decides the result. Unpinned, the same check
// passed at 18.8m and failed at 6.2m on consecutive runs of identical code.
// The game keeps its coin; the suite does not get to be flaky.
await page.evaluate(() => { window.__EMEEM__.CONFIG.monster.spawnSide = -1; });
await sleep(1200);

const boot = await page.evaluate(() => {
  const g = window.__EMEEM__;
  const gl = document.getElementById('game-canvas').getContext('webgl2')
          || document.getElementById('game-canvas').getContext('webgl');
  return {
    phase: g.state.phase,
    hasWebGL: !!gl,
    sceneChildren: g.ctx.scene.children.length,
    canvasW: document.getElementById('game-canvas').width,
  };
});
check('WebGL context created', boot.hasWebGL);
check('scene populated', boot.sceneChildren > 2, `${boot.sceneChildren} children`);
check('canvas sized', boot.canvasW > 0, `${boot.canvasW}px`);
check('starts on the menu', boot.phase === 'menu', boot.phase);
await page.screenshot({ path: `${SHOTS}/01-title.png` });

// ------------------------------------------------------- start the run
// Prefer the real PLAY button so the HUD wiring is exercised, not just the bus.
const play = page.locator('button', { hasText: /play/i }).first();
if (await play.count()) { await play.click({ timeout: 90000 }).catch(() => {}); }
await sleep(300);
let phase = await page.evaluate(() => window.__EMEEM__.state.phase);
if (phase !== 'playing') {
  console.log('  (PLAY button did not start the run; falling back to the bus)');
  await page.evaluate(() => window.__EMEEM__.bus.emit('start'));
  await sleep(300);
  phase = await page.evaluate(() => window.__EMEEM__.state.phase);
}
check('PLAY starts the run', phase === 'playing', phase);

// --------------------------------------------------- drive it around
const before = await page.evaluate(() => {
  const s = window.__EMEEM__.state;
  return { pos: s.player.pos.toArray(), monster: s.monster.pos.toArray(), score: s.score };
});

// Run forward with a couple of jumps and a strafe, on the keyboard fallback.
// Jumping while airborne is correctly refused, and the player spawns above the
// ground, so every jump has to wait for the feet to be down first. Under
// software rasterisation that fall takes over a second of wall time - long
// enough that a fixed sleep tests the fall instead of the button.
const onGround = () => page.waitForFunction(
  () => window.__EMEEM__.state.player.grounded === true, null, { timeout: 300000 });

await onGround();
await page.keyboard.down('ArrowUp');
await sleep(1500);
await onGround();
await page.keyboard.down('Space'); await sleep(150); await page.keyboard.up('Space');
await sleep(900);
// Hold right until the player has actually covered ground, rather than for a
// fixed wall-clock interval. Under software rasterisation the game runs at a
// few frames per second and maxDelta clamps each to 0.05s, so a 1.2s sleep can
// advance well under a second of GAME time - which tests the frame rate, not
// the controls.
await page.keyboard.down('ArrowRight');
const strafeFrom = await page.evaluate(() => window.__EMEEM__.state.player.pos.x);
await page.waitForFunction(
  (x0) => window.__EMEEM__.state.player.pos.x > x0 + 2.5, strafeFrom, { timeout: 25000 },
).catch(() => {});
await page.keyboard.up('ArrowRight');
await onGround();
await page.keyboard.down('Space'); await sleep(150); await page.keyboard.up('Space');
await sleep(2500);
await page.screenshot({ path: `${SHOTS}/02-gameplay.png` });
await sleep(2500);
await page.keyboard.up('ArrowUp');

const after = await page.evaluate(() => {
  const s = window.__EMEEM__.state;
  const w = window.__EMEEM__.world;
  return {
    pos: s.player.pos.toArray(),
    monster: s.monster.pos.toArray(),
    score: s.score,
    grounded: s.player.grounded,
    jumps: s.stats.jumps,
    colliders: w.colliders.length,
    monsterDist: s.monster.distanceToPlayer,
    dread: s.dread,
    level: s.level.name,
    finite: [...s.player.pos.toArray(), ...s.player.vel.toArray(), ...s.monster.pos.toArray()].every(Number.isFinite),
  };
});

const moved = Math.hypot(after.pos[0] - before.pos[0], after.pos[2] - before.pos[2]);
check('player moved on input', moved > 8, `${moved.toFixed(1)}m`);
check('player went "up" the screen (-Z)', after.pos[2] < before.pos[2] - 5, `z ${before.pos[2].toFixed(1)} -> ${after.pos[2].toFixed(1)}`);
check('player strafed right (+X)', after.pos[0] > before.pos[0] + 1.5, `x ${before.pos[0].toFixed(1)} -> ${after.pos[0].toFixed(1)}`);
check('jump button fired', after.jumps >= 2, `${after.jumps} jumps`);
check('player is on the ground, not falling forever', after.pos[1] > -2 && after.pos[1] < 12, `y=${after.pos[1].toFixed(2)}`);
check('world streamed obstacles', after.colliders > 20, `${after.colliders} colliders`);
check('monster is chasing', after.monsterDist < 60 && after.monsterDist > 0, `${after.monsterDist.toFixed(1)}m away`);
check('no NaN in physics state', after.finite);
// Collecting is not something to hope happens during a fixed drive: emeems sit
// roughly 8.5m apart and the scripted path may simply miss them, which made this
// check fail at random. Steer at the nearest one and wait for the score to move.
//
// He is sent well back first. The bot runs at the nearest prize whoever is
// standing beside it, and being caught in the middle freezes the score AND his
// speed, which then reads as two things broken that are not.
const collected = await page.evaluate(() => new Promise((res) => {
  const g = window.__EMEEM__;
  const s = g.state;
  s.monster.pos.set(s.player.pos.x, s.monster.pos.y, s.player.pos.z + 60);
  const start = s.score;
  const t0 = performance.now(), g0 = s.time;      // the game's own seconds: at one frame a second they are few
  const tick = () => {
    if (s.score > start) return res({ ok: true, score: s.score });
    if (s.time - g0 > 40 || performance.now() - t0 > 300000 || s.phase !== 'playing') return res({ ok: false, score: s.score, phase: s.phase });
    // Drive straight at whatever emeem.js currently reports as nearest.
    if (s.player.hasNearestEmeem) {
      const dx = s.player.nearestEmeem.x - s.player.pos.x;
      const dz = s.player.nearestEmeem.z - s.player.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      s.input.x = dx / d;
      s.input.z = -dz / d;      // input.z is +1 for -Z, hence the sign
    } else {
      s.input.x = 0; s.input.z = 1;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}));
await page.evaluate(() => { window.__EMEEM__.state.input.x = 0; window.__EMEEM__.state.input.z = 0; });
check('emeems are collectable', collected.ok, `score ${collected.score}${collected.phase ? `, ${collected.phase}` : ''}`);

// --------------------------------------- escalation + game over paths
await page.evaluate(() => {
  const g = window.__EMEEM__;
  for (let i = 0; i < 40; i++) g.ctx.addScore(1); // force the tier ladder
});
// Poll for the eased values to arrive rather than sleeping a fixed wall-clock
// time. Under software rasterisation the game runs at ~6fps and CONFIG.render
// .maxDelta clamps every frame to 0.05s, so a 1.2s sleep advances barely 0.35s
// of GAME time and the monster's speed ease has hardly started. Sleeping longer
// would work on this machine and break on a faster or slower one; waiting for
// convergence tests the behaviour instead of the frame rate.
// The bar is GAME time, not wall time. The monster's speed damps toward the
// tier target at rate 1.6, so converging from 4.6 to past 6 takes 0.46s of game
// time - but the wall time that costs depends entirely on the frame rate, and
// this suite shares a machine. A 40s wall-clock budget looked generous and
// still produced a 5.26 m/s failure on a loaded box, then passed at 6.97 on a
// quiet one, from identical code. So: run until the SIMULATION has advanced far
// enough for convergence to be a fact, and only then read the values.
await page.evaluate(() => {
  // Clear any golden-emeem slow before measuring. This check is about the TIER
  // ladder, and the bot collects whatever is nearest - which now includes
  // goldens, since they are prizes the hand reaches for. It found one and the
  // monster read 4.00 m/s: exactly tier 4's 7.3 * the 0.55 slow factor. That is
  // the feature working, not the ladder failing, so take the slow out of the
  // measurement rather than loosening the bar it would otherwise break.
  window.__EMEEM__.state.monster.slowT = 0;
  window.__T0__ = window.__EMEEM__.state.time;
});
const escalated = await page.waitForFunction(() => {
  const s = window.__EMEEM__.state;
  const settled = s.time - window.__T0__ > 3;   // 6.5x the 0.46s time constant
  if (!settled && (s.monster.speed <= 6 || s.dread <= 0.3)) return false;
  return { level: s.level.name, idx: s.levelIndex, speed: s.monster.speed, dread: s.dread, scale: s.monster.scale, gameSeconds: +(s.time - window.__T0__).toFixed(2) };
}, null, { timeout: 120000 }).then((h) => h.jsonValue()).catch(async () => page.evaluate(() => {
  const s = window.__EMEEM__.state;
  return { level: s.level.name, idx: s.levelIndex, speed: s.monster.speed, dread: s.dread, scale: s.monster.scale, gameSeconds: -1 };
}));
check('threat level escalates with score', escalated.idx >= 4, `${escalated.level} (tier ${escalated.idx})`);
check('monster speeds up with the tier', escalated.speed > 6, `${escalated.speed.toFixed(2)} m/s`);
check('dread rises', escalated.dread > 0.3, escalated.dread.toFixed(2));
await page.screenshot({ path: `${SHOTS}/03-escalated.png` });

// Timed INSIDE the page, from the real catch to the card's class changing. At
// this tier the Protector is fast enough to catch the hand by itself while the
// screenshot above is being taken, so a stopwatch started out here can begin a
// second or two late and blame the card for turning up early.
await page.evaluate(() => {
  const E = window.__EMEEM__;
  const T = window.__CARD__ = { died: 0, shown: 0 };
  const card = [...document.querySelectorAll('.emhud-ov')].find((o) => /run again/i.test(o.textContent));
  new MutationObserver(() => {
    if (!T.shown && !card.classList.contains('emhud-off')) T.shown = performance.now();
  }).observe(card, { attributes: true, attributeFilter: ['class'] });
  // Already caught? Then start a clean run, so the moment of death is ours.
  if (E.state.phase !== 'playing') E.bus.emit('restart');
  E.bus.on('caught', () => { if (!T.died) T.died = performance.now(); });
  E.bus.emit('caught', { score: E.state.score });
});
// The card is deliberately held back so the death camera - which abandons the
// fixed heading and swings round onto the creature's face - gets the screen to
// itself. Check the shot is actually running BEFORE the card, then wait it out:
// asserting the overlay at 700ms would fail, and "fixing" that by not holding
// the card would silently delete the shot.
//
// Ask whether the card is VISIBLE, not whether its text is in the DOM.
// document.body.innerText still returns text inside a visibility:hidden
// subtree, and the game-over overlay is always mounted and merely hidden - so
// an innerText probe reads true on the title screen, before a run has even
// started. It cannot tell a shown card from a hidden one, which is the only
// thing being asked here.
const cardShown = () => page.evaluate(() => {
  const ov = document.querySelector('.emhud-ov:not(.emhud-off)');
  if (!ov) return false;
  return /run again/i.test(ov.innerText) && getComputedStyle(ov).visibility === 'visible';
});

await sleep(300);
const dying = await page.evaluate(() => ({
  phase: window.__EMEEM__.state.phase,
  deathCam: window.__EMEEM__.engine.isDeathCamera(),
}));
check('getting caught ends the run', dying.phase === 'dead', dying.phase);
check('the death camera takes over', dying.deathCam === true, String(dying.deathCam));
await page.waitForFunction(() => {
  const ov = document.querySelector('.emhud-ov:not(.emhud-off)');
  return !!ov && /run again/i.test(ov.innerText);
}, null, { timeout: 12000 }).catch(() => {});
check('game over screen shows once the shot has landed', await cardShown());
const held = await page.evaluate(() => window.__CARD__.shown - window.__CARD__.died);
check('and the card does not cover the shot', held >= 2950, `held back ${Math.round(held)}ms after the catch`);
await page.screenshot({ path: `${SHOTS}/04-gameover.png` });

// Restart has to fully reset, otherwise run 2 inherits run 1's monster.
const again = page.locator('button', { hasText: /again|retry|restart/i }).first();
if (await again.count()) await again.click({ timeout: 90000 }).catch(() => {});
else await page.evaluate(() => window.__EMEEM__.bus.emit('restart'));
await page.waitForFunction(() => window.__EMEEM__.state.phase === 'playing', null, { timeout: 60000 }).catch(() => {});
await sleep(900);
const restarted = await page.evaluate(() => {
  const s = window.__EMEEM__.state;
  return { phase: s.phase, score: s.score, tier: s.levelIndex, dist: s.monster.distanceToPlayer };
});
check('restart resets the run', restarted.phase === 'playing' && restarted.score === 0 && restarted.tier === 0,
  `phase=${restarted.phase} score=${restarted.score} tier=${restarted.tier}`);
check('restart pushes the monster back', restarted.dist > 15, `${restarted.dist.toFixed(1)}m`);

// ------------------------------------------------------------- frame rate
const fps = await page.evaluate(() => new Promise((res) => {
  let n = 0; const t0 = performance.now();
  const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(n / ((performance.now() - t0) / 1000)); };
  requestAnimationFrame(tick);
}));
console.log(`  INFO  ~${fps.toFixed(1)} fps under software rasterisation`);

/**
 * Assert LIVENESS, not frame rate.
 *
 * This suite runs under swiftshader on a shared, often heavily loaded machine.
 * Swiftshader rasterises on the CPU, so its cost tracks OVERDRAW - how many
 * times each pixel gets shaded - which a forest full of overlapping canopies
 * makes far worse and which a real GPU discards almost for free with early-Z.
 * Measured here: the same build scored 6.1 fps as a field of boxes and 2.5 as a
 * forest, while the numbers that actually predict phone performance barely
 * moved. A frame-rate threshold in this environment therefore fails for reasons
 * that have nothing to do with the phone, and passes plenty of things that
 * would ruin it.
 *
 * So: the loop must be advancing, and the per-frame GPU work must stay inside a
 * budget an Adreno 830 would not notice.
 */
check('the loop is advancing', fps > 0.5, `${fps.toFixed(1)} fps`);

const gpu = await page.evaluate(() => {
  const E = window.__EMEEM__;
  const info = E.ctx.renderer.info;
  // engine.gpu, NOT info.render. renderer.info.autoReset is true, so every
  // render() call clears info.render and refills it with only that pass - and
  // the engine draws the world and THEN the 100px monster portrait. Reading
  // info.render afterwards therefore reports the PORTRAIT: a steady 20 calls
  // and 5,530 triangles that does not move when the world changes, because it
  // is not measuring the world. This suite asserted on that number for a long
  // time and it was quoted as the game's cost. engine.gpu is snapshotted right
  // after the main pass, which is the only moment it is true.
  const g = E.engine.gpu || { calls: 0, triangles: 0 };
  return {
    calls: g.calls,
    tris: g.triangles,
    portraitCalls: info.render.calls,   // what the old check was really reading
    geometries: info.memory.geometries,
    programs: info.programs ? info.programs.length : 0,
  };
});
console.log(`  INFO  main pass: ${gpu.calls} draw calls, ${gpu.tris.toLocaleString()} triangles ` +
            `(portrait pass adds ${gpu.portraitCalls}), ` +
            `${gpu.geometries} geometries, ${gpu.programs} shader programs`);
// Generous ceilings that still catch a real regression - a per-prop mesh
// instead of a merged chunk, or a shader recompile storm. Re-baselined once the
// counter was fixed: the real main pass is ~186 calls, so the old `< 160` rail
// was not merely measuring the portrait, it was a threshold the game had
// already passed without anything going red.
check('draw calls within a mobile budget', gpu.calls > 0 && gpu.calls < 320, `${gpu.calls}`);
check('triangles within a mobile budget', gpu.tris > 0 && gpu.tris < 400000, `${gpu.tris.toLocaleString()}`);
check('geometry count is bounded', gpu.geometries < 400, `${gpu.geometries}`);

// -------------------------------------------------------------- console
const realErrors = errors.filter((e) => !/WebGL|SwiftShader|GPU stall|Automatic fallback|deprecated/i.test(e));
check('no console errors', realErrors.length === 0, realErrors.slice(0, 5).join(' | '));

// -------------------------------------------------------------- shaders
// A shader that does not build stops nothing: what it should have drawn is simply not there, and a
// street has been flat grey that way. THREE's own message has "WebGL" in its name, which the check
// above leaves out, and behind the loading card the game turns it into a mere warning ("Lens effects
// off"). So both are asked here: what was said, and the chip itself, shader by shader.
const SHADER = /Shader Error|VALIDATE_STATUS|Lens effects off|undeclared identifier|ERROR: \d+:\d+/;
const unbuilt = (p) => p.evaluate(() => {
  const R = window.__EMEEM__.engine.renderer, gl = R.getContext(), bad = [];
  for (const q of R.info.programs) if (!gl.getProgramParameter(q.program, gl.LINK_STATUS)) bad.push(q.name || q.type || 'one without a name');
  return { all: R.info.programs.length, bad };
});
const shaders = async (label, p, said) => {
  const r = await unbuilt(p), loud = said.filter((t) => SHADER.test(t)).map((t) => t.replace(/\s+/g, ' ').slice(0, 160));
  check(`every shader builds, ${label}`, r.all > 20 && !r.bad.length && !loud.length, r.bad.length || loud.length ? `${r.bad.length} of ${r.all} did not: ${loud.slice(0, 2).join(' | ')}` : `${r.all} of them`);
};
await shaders('at the usual level', page, [...errors, ...warnings]);
await page.close();
{
  const low = await browser.newPage({ viewport: { width: 640, height: 300 } }), said = [];
  low.on('console', (m) => said.push(m.text())); low.on('pageerror', (e) => said.push('Shader Error? ' + e.message));
  await low.goto(URL + (URL.includes('?') ? '&' : '?') + 'q=0', { waitUntil: 'load', timeout: 120000 });
  await low.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 240000 });
  // Into the city, and a few frames of it: that is where the street is.
  await low.evaluate(() => { const S = window.__EMEEM__.state; S.spawn.x = -6; S.spawn.z = -352; S.mode = 'endless'; window.__EMEEM__.startRun(); S.env.weather = 'rain'; S.spawn.x = S.spawn.z = 0; });
  await low.evaluate(() => new Promise((res) => { let n = 0; const tick = () => (++n > 8 ? res() : requestAnimationFrame(tick)); requestAnimationFrame(tick); }));
  await shaders('at ?q=0', low, said);
}

await browser.close();
console.log(`\nScreenshots -> ${SHOTS}`);
if (fails.length) {
  console.log(`\n${fails.length} CHECK(S) FAILED:`);
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log('\nAll smoke checks passed.\n');
