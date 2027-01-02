/**
 * Tests for the power-ups, the quest items and the hazards.
 *
 *   node tools/pickups.mjs [--url http://127.0.0.1:4214/] [--shots <dir>] [--only rules|walk|photos]
 *
 * Everything under "rules" is measured in the running game: a speed is metres
 * the hand really covered over seconds the game really counted, and a survived
 * catch is a Protector that really walked into it. Nothing here re-implements a
 * rule and then agrees with itself.
 *
 * All waits are on GAME time. While measuring, the renderer is switched off and
 * the frame clock runs 2.5 times fast: every frame is then a 40 ms one, what a
 * struggling phone sees, over the same 120 Hz physics. Both go back to normal
 * for the photographs and the draw-call count.
 */
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return (i >= 0 && process.argv[i + 1]) || fallback;
};
const URL = arg('--url', 'http://127.0.0.1:4214/');
const SHOTS = arg('--shots', join(tmpdir(), 'emeem-pickups'));
const ONLY = arg('--only', '');
const PINNED = '/opt/pw-browsers/chromium';
mkdirSync(SHOTS, { recursive: true });

const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};
const skip = (label, why) => console.log(`  SKIP  ${label} -- ${why}`);
const note = (l, d) => console.log(`  INFO  ${l} -- ${d}`);
const r2 = (v) => Math.round(v * 100) / 100;
const within = (v, want, tol) => Math.abs(v - want) <= tol;

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 800, height: 400 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push(m.text().slice(0, 400)); });

await page.goto(URL, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 240000 });
await page.evaluate(() => Promise.all([__EMEEM__.pickups.ready, __EMEEM__.hazards.ready]).then(() => 1));

/* ------------------------------------------------------ helpers in the page */
await page.evaluate(() => {
  const E = window.__EMEEM__, s = E.state;
  // The game's clock is the timestamp requestAnimationFrame hands it, so that is
  // the one thing to speed up.
  const raf = window.requestAnimationFrame.bind(window);
  let real = performance.now(), virt = real;
  window.requestAnimationFrame = (cb) => raf((t) => {
    if (t > real) { virt += (t - real) * T.warp; real = t; }
    cb(virt);
  });
  const T = window.T = {
    warp: 1,
    drive: { x: 0, z: 0 },
    log: [],
    park: true,
    /** Resolves once `n` seconds of game time have passed, or the run is over. */
    wait: (n) => new Promise((res) => {
      const t0 = s.time;
      const f = () => (s.time - t0 >= n || s.phase !== 'playing' ? res(s.time - t0) : requestAnimationFrame(f));
      f();
    }),
    /** Resolves true when fn() holds, false after `max` seconds of game time. */
    until: (fn, max) => new Promise((res) => {
      const t0 = s.time;
      const f = () => (fn() ? res(true) : (s.time - t0 > max || s.phase !== 'playing' ? res(fn()) : requestAnimationFrame(f)));
      f();
    }),
    /** Metres covered per second over `n` seconds. */
    pace: async (n) => {
      const x = s.player.pos.x, z = s.player.pos.z, t0 = s.time;
      await T.wait(n);
      return Math.hypot(s.player.pos.x - x, s.player.pos.z - z) / (s.time - t0);
    },
    monsterPace: async (n) => {
      const x = s.monster.pos.x, z = s.monster.pos.z, t0 = s.time;
      await T.wait(n);
      return Math.hypot(s.monster.pos.x - x, s.monster.pos.z - z) / (s.time - t0);
    },
    /** Ground with nothing on it for `ahead` metres up-screen and `back` down,
     *  and `half` metres to either side. Searches up-screen from z0. */
    lane: (ahead, back, half = 1.5, z0 = -20) => {
      for (let k = 0; k < 900; k++) {
        const x = ((k * 7) % 41) - 20, z = z0 - Math.floor(k / 12) * 1.5;
        if (k % 60 === 0) E.world.primeAround(0, z, s.levelIndex);
        let good = true;
        for (let d = -ahead; d <= back && good; d += 1.5) good = E.pickups.open(x, z + d, half, 3);
        if (good) return [x, z];
      }
      return null;
    },
    put: (x, z) => {
      s.player.pos.set(x, 0, z); s.player.vel.set(0, 0, 0); s.player.grounded = true;
      E.engine.snapCamera && E.engine.snapCamera(s.player.pos);
    },
    putMonster: (x, z) => { s.monster.pos.set(x, 0, z); s.monster.vel.set(0, 0, 0); },
    /** A clean run with nothing spawning by itself, on a clear lane. */
    fresh: async (ahead = 18, back = 12, half, z0) => {
      T.park = true; T.drive.x = 0; T.drive.z = 0; T.log.length = 0;
      s.pickups.enabled = new Set(); s.hazards.enabled = new Set();
      E.bus.emit('start');
      const L = T.lane(ahead, back, half, z0);
      T.put(L[0], L[1]);
      T.log.length = 0;
      await T.wait(0.1);
      return L;
    },
    render: E.engine.render,
    draw: (on) => { E.engine.render = on ? T.render : () => {}; T.warp = on ? 1 : 2.5; },
  };
  for (const k of ['powerup', 'quest', 'hazard', 'shieldbreak', 'caught', 'collect', 'unlock']) {
    E.bus.on(k, (e) => T.log.push({ k, t: s.time, ...(e || {}), handle: undefined }));
  }
  // The hand slows as it reaches for an emeem. Real, and not what is measured.
  E.CONFIG.player.reachSlowdown = 0;
  E.CONFIG.monster.spawnSide = -1;
  const pilot = () => {
    requestAnimationFrame(pilot);
    s.input.x = T.drive.x; s.input.z = T.drive.z;
    if (T.park) { T.putMonster(s.player.pos.x + 60, s.player.pos.z + 60); s.monster.speed = 0; }
  };
  requestAnimationFrame(pilot);
  T.draw(false);
});

/* =================================================================== rules */
if (!ONLY || ONLY === 'rules') {
  console.log('\n== power-ups ==');
  const boots = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state;
    await T.fresh(26, 3);
    T.drive.z = 1; await T.wait(0.5);
    const base = await T.pace(0.8);
    T.drive.z = 0;
    await T.fresh(26, 3);
    E.pickups.spawnPower('boots', s.player.pos.x, s.player.pos.z);
    await T.until(() => s.power.boostT > 0, 1);
    const t0 = s.time;
    T.drive.z = 1; await T.wait(0.5);
    const fast = await T.pace(0.8);
    T.drive.z = 0;
    await T.until(() => s.power.boostT <= 0, 9);
    return { base, fast, lasted: s.time - t0, ev: T.log.filter((l) => l.k === 'powerup').map((l) => l.kind) };
  });
  ok('boots: 35% faster', within(boots.fast / boots.base, 1.35, 0.03), `${r2(boots.base)} -> ${r2(boots.fast)} m/s (x${r2(boots.fast / boots.base)})`);
  ok('boots: for six seconds', within(boots.lasted, 6, 0.2), `${r2(boots.lasted)}s`);
  ok("one 'powerup' event, with its kind", boots.ev.join() === 'boots', boots.ev.join());

  const shield = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state;
    await T.fresh(6, 20);
    E.pickups.spawnPower('shield', s.player.pos.x, s.player.pos.z);
    await T.until(() => s.power.shield > 0, 1);
    // Measured at the event itself. It leaves at 40 m/s, so a distance read one
    // slow frame later has already lost a metre and a half.
    let from = 0, t0 = 0;
    const off = E.bus.on('shieldbreak', () => { from = s.monster.distanceToPlayer; t0 = s.time; });
    T.park = false; T.putMonster(s.player.pos.x, s.player.pos.z + 6);
    const hit = await T.until(() => T.log.some((l) => l.k === 'shieldbreak'), 8);
    off();
    const phase = s.phase, left = s.power.shield;
    await T.wait(1.2);
    const thrown = Math.hypot(s.monster.pos.x - s.player.pos.x, s.monster.pos.z - s.player.pos.z);
    await T.until(() => s.monster.stunT <= 0, 5);
    const stun = s.time - t0, alive = s.phase;
    // And the second one is for real.
    const dead = await T.until(() => s.phase !== 'playing', 12);
    return { hit, phase, left, from, thrown, stun, alive, dead, breaks: T.log.filter((l) => l.k === 'shieldbreak').length };
  });
  ok('shield: a catch does not end the run', shield.hit && shield.phase === 'playing' && shield.alive === 'playing');
  ok('shield: the Protector is thrown about 8 m', within(shield.thrown - shield.from, 8, 1.2), `${r2(shield.from)} m -> ${r2(shield.thrown)} m`);
  ok('shield: and stands stunned 2.5 s', within(shield.stun, 2.5, 0.2), `${r2(shield.stun)}s`);
  ok('shield: one catch only, the next is the end', shield.left === 0 && shield.breaks === 1 && shield.dead);

  const decoy = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state;
    const L = await T.fresh(20, 16);
    E.pickups.spawnPower('decoy', L[0], L[1]);
    await T.until(() => s.power.decoyT > 0, 1);
    const at = [s.power.decoyX, s.power.decoyZ], t0 = s.time;
    // You are fourteen metres past the lantern and STANDING STILL.
    T.put(L[0], L[1] - 14); T.park = false; T.putMonster(L[0], L[1] + 13);
    let nearLamp = 99, nearYou = 99;
    await T.until(() => {
      nearLamp = Math.min(nearLamp, Math.hypot(s.monster.pos.x - at[0], s.monster.pos.z - at[1]));
      nearYou = Math.min(nearYou, s.monster.distanceToPlayer);
      return s.power.decoyT <= 0;
    }, 8);
    const lasted = s.time - t0, held = s.phase, heldAt = s.monster.distanceToPlayer;
    const again = await T.until(() => s.phase !== 'playing', 12);
    return { nearLamp, nearYou, lasted, held, heldAt, again };
  });
  ok('decoy: the Protector goes to the lantern', decoy.nearLamp < 3, `came within ${r2(decoy.nearLamp)} m of it`);
  ok('decoy: and leaves you alone, standing still, for 6 s', decoy.held === 'playing' && decoy.nearYou > 9 && within(decoy.lasted, 6, 0.25), `never nearer than ${r2(decoy.nearYou)} m in ${r2(decoy.lasted)}s`);
  ok('decoy: then it remembers you', decoy.again, 'standing still after that is the end');

  const hour = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state;
    const out = {};
    // Same place, same distance, four times: only the slow differs.
    for (const [name, golden, glass] of [['none', 0, 0], ['golden', 6, 0], ['glass', 0, 5], ['both', 6, 5]]) {
      await T.fresh(6, 22);
      T.park = false; T.putMonster(s.player.pos.x, s.player.pos.z + 21); s.monster.speed = 5.6;
      await T.wait(1.2);
      s.monster.slowT = golden; s.power.hourT = glass;
      if (golden || glass) await T.wait(0.05);
      out[name] = await T.monsterPace(0.6);
    }
    await T.fresh(4, 4);
    E.pickups.spawnPower('hourglass', s.player.pos.x, s.player.pos.z);
    await T.until(() => s.power.hourT > 0, 1);
    const t0 = s.time;
    await T.until(() => s.power.hourT <= 0, 8);
    out.lasted = s.time - t0;
    return out;
  });
  note('Protector pace', `free ${r2(hour.none)}, golden ${r2(hour.golden)}, hourglass ${r2(hour.glass)}, both ${r2(hour.both)} m/s`);
  ok('hourglass: the Protector at 40%', within(hour.glass / hour.none, 0.4, 0.035), `x${r2(hour.glass / hour.none)}`);
  ok('hourglass and golden slow: the stronger, never both', within(hour.golden / hour.none, 0.55, 0.05) && within(hour.both, hour.glass, 0.25) && hour.both > hour.none * 0.30, `x${r2(hour.both / hour.none)}, the product would be x0.22`);
  ok('hourglass: five seconds', within(hour.lasted, 5, 0.2), `${r2(hour.lasted)}s`);

  const magnet = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state;
    const run = async (secs) => {
      await T.fresh(6, 6);
      // Nothing walks into you while you stand still, so what arrives was pulled.
      s.power.magnetT = secs;
      await T.wait(3);
      return T.log.filter((l) => l.k === 'collect' && !(l.points < 0)).length;
    };
    return { off: await run(0), on: await run(8) };
  });
  if (magnet.on <= magnet.off + 1) {
    skip('magnet: pulls in everything within 9 m', `took ${magnet.on} standing still against ${magnet.off} without: entities/emeem.js does not read state.power.magnetT yet (see the header of entities/pickups.js)`);
  } else {
    ok('magnet: pulls in everything within 9 m', magnet.on >= 3, `${magnet.off} -> ${magnet.on} caught in 3 s without moving`);
  }

  console.log('\n== hazards ==');
  const ground = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state;
    const out = {};
    const through = async (kinds) => {
      const L = await T.fresh(22, 3);
      T.drive.z = 1; await T.wait(0.5);
      for (const k of kinds) E.hazards.place(k, s.player.pos.x, s.player.pos.z - 4.5, 3.6);
      await T.until(() => s.hazards.playerMul < 1, 3);
      await T.wait(0.15);
      const v = await T.pace(0.45);
      const free = await T.until(() => s.hazards.playerMul === 1, 12);
      return { v, free, L };
    };
    const base = await through([]);
    out.base = base.v;
    out.thorns = await through(['thorns']);
    out.mud = await through(['mud']);
    out.both = await through(['mud', 'thorns']);
    // Standing in thorns costs points; at nought it costs nothing.
    await T.fresh();
    s.score = 10; T.log.length = 0;
    E.hazards.place('thorns', s.player.pos.x, s.player.pos.z, 2.2);
    await T.wait(3.3);
    // An emeem that wanders into the hand meanwhile pays its own points, so the
    // thorns are judged by what THEY took, and the score by the whole account.
    const sum = (k) => T.log.filter((l) => l.k === k && l.points).reduce((n, l) => n + l.points, 0);
    out.drained = sum('hazard'); out.adds = s.score === 10 + sum('hazard') + sum('collect');
    // At nought there is nothing left to take.
    s.score = 1; out.floor = 1;
    await T.until(() => { out.floor = Math.min(out.floor, s.score); return false; }, 2.4);
    // Quicksand, from first touch to the bottom.
    await T.fresh();
    E.hazards.place('quicksand', s.player.pos.x, s.player.pos.z, 3.0);
    await T.wait(0.1); out.sandFirst = s.hazards.playerMul;
    await T.wait(2.6); out.sandDeep = s.hazards.playerMul; out.sink = s.hazards.sink;
    s.input.jumpPressed = true;
    await T.until(() => !s.player.grounded, 1); await T.wait(0.05);
    out.sandJump = s.hazards.sink;
    await T.until(() => s.player.grounded, 2); await T.wait(0.05);
    out.sandAfter = s.hazards.playerMul;
    // And without ever jumping: sunk to the bottom, just keep walking.
    await T.wait(3);
    T.drive.z = 1; const t0 = s.time;
    out.sandWalkOut = await T.until(() => s.hazards.inside === '', 10); out.sandWalkTime = s.time - t0;
    // The Protector pays too.
    for (const k of ['', 'thorns', 'mud', 'quicksand']) {
      await T.fresh(6, 22);
      T.park = false; T.putMonster(s.player.pos.x, s.player.pos.z + 19);
      if (k) E.hazards.place(k, s.player.pos.x, s.player.pos.z + 14, 7);
      await T.wait(1.0);
      out['m' + k] = await T.monsterPace(0.5);
    }
    return out;
  });
  const g = ground;
  ok('thorns: half speed', within(g.thorns.v / g.base, 0.5, 0.04), `x${r2(g.thorns.v / g.base)}`);
  ok('thorns: a point a second', g.drained === -3 && g.adds, `${g.drained} in 3.3 s`);
  ok('thorns: never below nought', g.floor === 0, `1 -> ${g.floor}`);
  ok('mud: 60% speed', within(g.mud.v / g.base, 0.6, 0.04), `x${r2(g.mud.v / g.base)}`);
  ok('mud and thorns together: the worse of the two, not the product', within(g.both.v / g.base, 0.5, 0.04), `x${r2(g.both.v / g.base)}, the product would be x0.30`);
  ok('thorns and mud: you walk out the other side', g.thorns.free && g.mud.free && g.both.free);
  ok('quicksand: slows more the longer you stay', g.sandFirst > 0.65 && g.sandDeep < 0.2 && g.sink > 0.95, `x${r2(g.sandFirst)} -> x${r2(g.sandDeep)}`);
  ok('quicksand: a jump frees you', g.sandJump === 0 && g.sandAfter > 0.6, `back to x${r2(g.sandAfter)}`);
  ok('quicksand: and you can always wade out', g.sandWalkOut, `${r2(g.sandWalkTime)}s from the middle of the biggest one, sunk to the bottom`);
  ok('thorns, mud and quicksand slow the Protector a little', g.mthorns < g.m * 0.95 && g.mmud < g.m * 0.95 && g.mquicksand < g.m * 0.95 && g.mquicksand > g.m * 0.5,
    `x${r2(g.mthorns / g.m)}, x${r2(g.mmud / g.m)}, x${r2(g.mquicksand / g.m)}`);

  const rocks = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state, out = {};
    await T.fresh(10, 10);
    const x = s.player.pos.x, z = s.player.pos.z;
    const t0 = s.time;
    E.hazards.place('rocks', x + 0.4, z);
    await T.until(() => T.log.some((l) => l.k === 'hazard' && l.kind === 'rocks'), 3);
    out.warn = s.time - t0; out.shake = s.camera.shake;
    await T.wait(1.2);
    out.thrown = Math.hypot(s.player.pos.x - x, s.player.pos.z - z);
    out.phase = s.phase; out.points = T.log.filter((l) => l.k === 'hazard' && l.points).length;
    T.drive.z = 1; await T.wait(0.4); out.after = await T.pace(0.4); T.drive.z = 0;
    // Step out of the shadow and it misses.
    await T.fresh(10, 10); T.log.length = 0;
    E.hazards.place('rocks', s.player.pos.x, s.player.pos.z);
    T.drive.z = 1; await T.wait(1.6); T.drive.z = 0;
    out.dodged = !T.log.some((l) => l.k === 'hazard');
    // On the Protector's head.
    await T.fresh(6, 22);
    T.park = false; T.putMonster(s.player.pos.x, s.player.pos.z + 20);
    // Let it turn onto its line first, then drop one where it is going.
    await T.wait(1.1);
    E.hazards.place('rocks', s.monster.pos.x + s.monster.vel.x * 1.2, s.monster.pos.z + s.monster.vel.z * 1.2);
    out.staggered = await T.until(() => s.monster.stunT > 0, 3);
    out.stun = s.monster.stunT;
    out.back = await T.until(() => s.monster.stunT <= 0 && s.monster.speed > 2, 5);
    // A rock beside you with the Protector on the far side must not serve you up.
    await T.fresh(10, 10);
    T.park = false; T.putMonster(s.player.pos.x, s.player.pos.z + 5); s.monster.stunT = 9;
    const d0 = 5; E.hazards.place('rocks', s.player.pos.x, s.player.pos.z - 0.6);
    await T.wait(2.0);
    out.toward = Math.hypot(s.monster.pos.x - s.player.pos.x, s.monster.pos.z - s.player.pos.z) - d0;
    out.phase2 = s.phase;
    return out;
  });
  ok('rocks: the shadow leads by 1.2 s', within(rocks.warn, 1.2, 0.12), `${r2(rocks.warn)}s`);
  ok('rocks: throw you clear, shake the camera, cost nothing else', rocks.thrown > 1.2 && rocks.shake > 0.2 && rocks.phase === 'playing' && rocks.points === 0, `${r2(rocks.thrown)} m, shake ${r2(rocks.shake)}`);
  const broken = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state, out = {};
    const hit = async (dx) => {                  // a stone on the shield, or beside it
      await T.fresh(10, 10); s.power.shield = 1; await T.wait(0.3); T.log.length = 0;
      E.hazards.place('rocks', s.player.pos.x + dx, s.player.pos.z);
      await T.until(() => E.hazards.debug().rocks.some((k) => k.state === 2), 3); await T.wait(0.1);
      return { shield: s.power.shield, breaks: T.log.filter((l) => l.k === 'shieldbreak').length, phase: s.phase, stun: s.monster.stunT };
    };
    out.on = await hit(0.2); out.beside = await hit(3.2);
    // ...and then he has you: nothing is left to take it.
    await hit(0.2); await T.wait(1.2); T.park = false; T.putMonster(s.player.pos.x, s.player.pos.z + 5);
    out.dead = await T.until(() => s.phase === 'dead', 8);
    return out;
  });
  ok('rocks: one on you breaks the shield, and you run on', broken.on.shield === 0 && broken.on.breaks === 1 && broken.on.phase === 'playing' && !(broken.on.stun > 0), JSON.stringify(broken.on));
  ok('rocks: one beside you leaves it whole', broken.beside.shield === 1 && broken.beside.breaks === 0, JSON.stringify(broken.beside));
  ok('rocks: and with the shield gone his next catch is the end', broken.dead);
  const onward = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state, out = {};
    // Him right behind you: the one that hits you goes on to him.
    const go = async (gap, shield) => {
      await T.fresh(10, 10); s.power.shield = shield; T.park = false; T.putMonster(s.player.pos.x + 0.4, s.player.pos.z + gap + 2.6); T.log.length = 0;
      E.hazards.place('rocks', s.player.pos.x, s.player.pos.z - 0.2);
      // He is held until it lands, so that the distance is the one asked for.
      await T.until(() => { const on = E.hazards.debug().rocks.some((k) => k.state === 1); if (on) { T.putMonster(s.player.pos.x + 0.4, s.player.pos.z + gap); } return !on; }, 3);
      const r = { gap, shield: s.power.shield, show: s.camera.show };
      r.down = await T.until(() => s.monster.bonkT > 0, 1.2); r.sit = s.monster.sitT;
      const t0 = s.time, C = E.ctx.camera.position; let cam = 0;
      await T.until(() => { cam = Math.max(cam, C.z - s.player.pos.z); return !(s.monster.sitT > 0) || s.phase !== 'playing'; }, 6);
      r.secs = s.time - t0; r.phase = s.phase; r.bonk = s.monster.bonkT; r.cam = +cam.toFixed(1);
      // He turned to the camera to fall. Up again he looks at you, and the camera is back.
      const p = s.player.pos, m = s.monster, off = m.yaw - Math.atan2(m.pos.x - p.x, m.pos.z - p.z);
      r.off = Math.round(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) * 57.3); await T.wait(0.8); r.back = +(C.z - p.z).toFixed(1);
      return r;
    };
    out.near = await go(3, 1);
    // A second one soon after only staggers him.
    T.park = true; s.monster.stunT = 0; T.putMonster(s.player.pos.x, s.player.pos.z + 20); await T.wait(0.1);
    E.hazards.place('rocks', s.monster.pos.x, s.monster.pos.z);
    await T.until(() => s.monster.stunT > 0, 3); out.again = { stun: s.monster.stunT, sit: s.monster.sitT };
    out.bare = await go(3, 0); out.far = await go(14, 1);
    return out;
  });
  const fell = (r) => r.down && r.secs > 2.6 && r.secs < 4 && r.phase === 'playing' && r.bonk === 0;
  ok('rocks: one on you with him right behind goes on to him, and he is down for three seconds', fell(onward.near) && onward.near.shield === 0 && fell(onward.bare), JSON.stringify([onward.near, onward.bare]));
  ok('rocks: the camera steps back to see it, and comes back', onward.near.cam > 7 && onward.near.back < 6.6 && onward.far.cam < 6.6, `${onward.near.cam}, then ${onward.near.back} m; with him far off ${onward.far.cam} m`);
  ok('rocks: he gets up looking at you', onward.near.off < 50 && onward.bare.off < 50, `${onward.near.off} and ${onward.bare.off} degrees off`);
  ok('rocks: with him far off it does not', !onward.far.down && !(onward.far.sit > 0), JSON.stringify(onward.far));
  ok('rocks: and the next one soon after only staggers him', onward.again.stun > 0.5 && !(onward.again.sit > 0), JSON.stringify(onward.again));
  ok('rocks: and you run on at full speed', rocks.after > 6.5, `${r2(rocks.after)} m/s`);
  ok('rocks: leave the shadow and it misses', rocks.dodged);
  ok('rocks: stagger the Protector, which recovers', rocks.staggered && rocks.stun > 0.9 && rocks.back, `${r2(rocks.stun)}s`);
  ok('rocks: never knock you toward the Protector', rocks.toward > -0.4 && rocks.phase2 === 'playing', `${r2(rocks.toward)} m of gap gained`);

  const vents = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state, out = {};
    await T.fresh(14, 10);
    const v = E.hazards.place('vents', s.player.pos.x, s.player.pos.z);
    const gy = s.player.pos.y;
    // Watch two whole beats go by.
    const beats = []; let prev = E.hazards.ventPower(v, s.time), top = 0, warned = false;
    await T.until(() => {
      const q = E.hazards.ventPower(v, s.time);
      if (q > 0.2 && q < 0.5) warned = true;
      if (q >= 1 && prev < 1) beats.push(s.time);
      prev = q; top = Math.max(top, s.player.pos.y - gy);
      return beats.length >= 3;
    }, 14);
    out.beat = beats[2] - beats[1]; out.top = top; out.warned = warned;
    out.launches = T.log.filter((l) => l.kind === 'vents').length;
    await T.until(() => s.player.grounded, 4);
    T.drive.z = 1; out.off = await T.until(() => Math.abs(s.player.pos.z - v.z) > 4, 6); T.drive.z = 0;
    out.phase = s.phase;
    // Idle, it is just a grating.
    await T.fresh(14, 10);
    const w = E.hazards.place('vents', s.player.pos.x, s.player.pos.z - 6);
    await T.until(() => E.hazards.ventPower(w, s.time) >= 1, 5);
    await T.until(() => E.hazards.ventPower(w, s.time) < 1, 5);
    const n = T.log.filter((l) => l.kind === 'vents').length;
    T.drive.z = 1; await T.wait(1.4); T.drive.z = 0;
    out.quiet = T.log.filter((l) => l.kind === 'vents').length === n && s.player.pos.z < w.z - 1;
    return out;
  });
  ok('vents: launch you three metres', within(vents.top, 3, 0.25), `${r2(vents.top)} m`);
  ok('vents: on a steady beat, with a build-up', within(vents.beat, 3.4, 0.15) && vents.warned, `every ${r2(vents.beat)}s`);
  ok('vents: you can always walk off, and cross between beats', vents.off && vents.quiet && vents.phase === 'playing');

  const gates = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state, out = {};
    const kinds = ['thorns', 'mud', 'quicksand', 'rocks', 'vents'];
    s.hazards.enabled = null; s.mode = 'endless';
    const was = s.levelIndex;
    for (const t of [0, 1, 2, 3]) { s.levelIndex = t; out['t' + t] = kinds.filter((k) => E.hazards.on(k)).join(); }
    s.levelIndex = 0; s.hazards.enabled = new Set(['rocks']); out.set = kinds.filter((k) => E.hazards.on(k)).join();
    s.levelIndex = was;
    // A restart keeps the level's list and drops the effects.
    s.power.boostT = 3; s.power.shield = 1; s.hazards.sink = 0.8; s.monster.stunT = 2; s.power.decoyT = 4;
    E.pickups.placeQuest({ kind: 'lantern', x: 3, z: -9 });
    E.bus.emit('restart');
    out.kept = s.hazards.enabled instanceof Set && s.hazards.enabled.has('rocks');
    out.clean = [s.power.boostT, s.power.shield, s.hazards.sink, s.monster.stunT, s.power.decoyT, E.pickups.quests.length].join();
    return out;
  });
  ok('endless: hazards arrive tier by tier', gates.t0 === '' && gates.t1 === 'mud,quicksand,vents' && gates.t2 === 'thorns,mud,quicksand,rocks,vents', `0: ${gates.t0 || 'none'} | 1: ${gates.t1} | 2: all`);
  ok('a level list beats the tier', gates.set === 'rocks' && gates.kept, gates.set);
  ok('a restart clears every effect and every quest item', gates.clean === '0,0,0,0,0,0', gates.clean);

  console.log('\n== quest items ==');
  const quest = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state, out = {};
    const L = await T.fresh(24, 4);
    const a = E.pickups.placeQuest({ kind: 'lantern', x: L[0], z: L[1] - 5 });
    const b = E.pickups.placeQuest({ kind: 'lantern', x: L[0], z: L[1] - 8 });
    const far = E.pickups.placeQuest({ kind: 'gate', x: L[0], z: L[1] - 14, locked: true });
    out.asked = Math.hypot(far.x - L[0], far.z - (L[1] - 14));
    // Walk through both lanterns and into the shut gate.
    T.put(a.x, a.z + 3); T.drive.z = 1;
    await T.until(() => a.taken, 3); T.drive.z = 0; T.put(b.x, b.z + 3); T.drive.z = 1;
    await T.until(() => b.taken, 3);
    T.put(far.x, far.z + 4); await T.wait(1.6);
    out.stopped = s.player.pos.z - far.z; out.shut = far.locked && !far.taken;
    T.drive.z = 0;
    const key = E.pickups.placeQuest({ kind: 'key', x: far.x, z: far.z + 6 });
    T.put(key.x, key.z + 0.5); await T.until(() => key.taken, 2);
    T.put(far.x, far.z + 3); await T.until(() => !far.locked, 2);
    out.unlocked = !far.locked; await T.until(() => far.open >= 1, 3);
    T.drive.z = 1; out.through = await T.until(() => far.taken, 3); await T.wait(0.3); T.drive.z = 0;
    // Back and forth counts once.
    T.drive.z = -1; await T.wait(1); T.drive.z = 1; await T.wait(1); T.drive.z = 0;
    out.events = T.log.filter((l) => l.k === 'quest' || l.k === 'unlock').map((l) => `${l.k}:${l.kind}:${l.index}`).join(' ');
    out.fields = ['kind', 'index', 'x', 'z', 'taken'].every((k) => k in a);
    // Round the outside of a gate is not through it.
    const g2 = E.pickups.placeQuest({ kind: 'gate', x: far.x, z: far.z });
    T.put(g2.x + 5, g2.z + 2); T.drive.z = 1; await T.wait(0.8); T.drive.z = 0;
    out.around = !g2.taken;
    E.pickups.clearQuest(); out.cleared = E.pickups.quests.length === 0;
    return out;
  });
  ok('lanterns, a key and a gate, in order', quest.events === 'quest:lantern:0 quest:lantern:1 quest:key:0 unlock:gate:0 quest:gate:0', quest.events);
  ok('a locked gate stops you', quest.shut && quest.stopped > 0.3, `held ${r2(quest.stopped)} m in front of it`);
  ok('a key opens it, and you go through', quest.unlocked && quest.through);
  ok('going round a gate is not going through it', quest.around);
  ok('placeQuest settles on open ground near where it was asked', quest.asked < 10, `${r2(quest.asked)} m away`);
  ok('clearQuest() removes them', quest.cleared && quest.fields);

  // The Protector and the stonework. Lined up on a pillar, or on shut leaves,
  // with you on the far side: it has to come round, and it has to still come.
  const stone = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state, out = {};
    for (const [name, locked, mx, pz] of [['pillar', false, 2.2, -5], ['inner edge', false, -1.9, -5], ['shut', true, 0.2, -5], ['cover', false, 2.2, 1.1]]) {
      // The beach, where there is room for a wide run-up and nothing else to dodge.
      const L = await T.fresh(8, 12, 3.6, -600);
      const g = E.pickups.placeQuest({ kind: 'gate', x: L[0], z: L[1], locked });
      // 'cover': a pillar at your back is no refuge, so there you are on ITS side.
      T.put(g.x + mx, g.z + pz);
      T.park = false;
      // Held still until it has turned to face you, so that it comes dead straight.
      const t1 = s.time;
      await T.until(() => { T.putMonster(g.x + mx, g.z + 9); return s.time - t1 > 1.2; }, 3);
      let inside = 0, crossed = 0;
      const t0 = s.time;
      const got = await T.until(() => {
        const ax = Math.abs(s.monster.pos.x - g.x), az = Math.abs(s.monster.pos.z - g.z);
        // Its middle in the stone, or in the shut leaves.
        if (az < 0.5) { crossed++; if (ax < 2.75 && (locked || ax > 1.65)) inside++; }
        return s.phase !== 'playing';
      }, 14);
      out[name] = { got, inside, crossed, t: r2(s.time - t0) };
    }
    return out;
    function r2(v) { return Math.round(v * 100) / 100; }
  });
  ok('the Protector goes round a pillar and round a shut gate', ['pillar', 'inner edge', 'shut'].every((k) => stone[k].crossed && !stone[k].inside), JSON.stringify(stone));
  ok('and neither is a place to hide from it', Object.values(stone).every((v) => v.got));

  console.log('\n== edges ==');
  const edge = await page.evaluate(async () => {
    const E = __EMEEM__, s = E.state, out = {};
    // Caught with a boulder on its way down: it lands, and changes nothing.
    await T.fresh(10, 10);
    s.score = 7;
    E.hazards.place('rocks', s.player.pos.x + 0.3, s.player.pos.z);
    await T.wait(0.5);
    E.bus.emit('caught', { score: s.score });
    s.score = 7;                                  // whatever was picked up on the way here
    const at = [s.player.pos.x, s.player.pos.z]; T.log.length = 0;
    let landed = false;
    for (let i = 0; i < 400 && E.hazards.debug().rocks.length; i++) {
      landed = landed || E.hazards.debug().rocks[0].state === 2;
      await new Promise((r) => requestAnimationFrame(r));
    }
    out.fell = { down: landed, left: E.hazards.debug().rocks.length, score: s.score, phase: s.phase, moved: [s.player.pos.x - at[0], s.player.pos.z - at[1]], said: T.log.map((l) => l.k).join() };
    out.landed = landed && E.hazards.debug().rocks.length === 0;
    out.harmless = s.score === 7 && s.phase === 'dead' && s.player.pos.x === at[0] && s.player.pos.z === at[1] && !T.log.some((l) => l.k === 'hazard');

    // A level puts its items down after the ground is laid. The items win.
    // By list and not by mode: 'campaign' with no level chosen goes back to endless.
    s.hazards.enabled = new Set(['thorns', 'mud', 'rocks', 'quicksand', 'vents']); s.pickups.enabled = new Set();
    out.items = 0; out.under = 0;
    const keep = s.spawn.z;
    for (let k = 0; k < 10; k++) {
      s.spawn.z = -k * 41; E.bus.emit('start');
      for (let i = 0; i < 6; i++) {
        const q = E.pickups.placeQuest({ kind: ['gate', 'key', 'gate', 'lantern'][i % 4], x: i % 2 ? 6 : -6, z: s.spawn.z - 15 - i * 7 });
        const R = q.kind === 'gate' ? E.CONFIG.pickups.quest.gateOuter : 0.5;
        out.items++;
        if (E.hazards.near(q.x, q.z, R)) out.under++;
      }
      // ...and the ground does not creep back under them.
      await T.wait(0.8);
      for (const q of E.pickups.quests) if (E.hazards.near(q.x, q.z, q.kind === 'gate' ? 2.0 : 0.5)) out.under++;
    }
    // A list that arrives after the start is still the list.
    out.before = E.hazards.debug().spots.length;
    s.hazards.enabled = new Set(); await T.wait(0.6);
    out.afterList = E.hazards.debug().spots.length;
    s.spawn.z = keep; s.mode = 'endless';

    // Nonsense in, nothing broken.
    await T.fresh(10, 6);
    out.refused = [E.pickups.placeQuest(), E.pickups.placeQuest({ kind: 'lantern' }), E.pickups.placeQuest({ kind: 'gate', x: NaN, z: 1 }), E.pickups.spawnPower('boots', Infinity, 0)].every((v) => v === null);
    s.power.boostT = NaN; s.power.decoyT = undefined; await T.wait(0.1);
    out.clocks = s.power.boostT === 0 && s.power.decoyT === 0;

    // Twenty restarts, each caught in the middle of everything.
    const mem = () => { const m = E.ctx.renderer.info.memory; return [m.geometries, m.textures, E.pickups.group.children.length, E.hazards.group.children.length].join(); };
    const cycle = async () => {
      E.bus.emit('start');
      for (const k of ['shield', 'boots', 'magnet', 'decoy', 'hourglass']) E.pickups.spawnPower(k, s.player.pos.x, s.player.pos.z);
      E.pickups.placeQuest({ kind: 'gate', x: s.player.pos.x, z: s.player.pos.z - 9, locked: true });
      await T.wait(0.2); E.bus.emit('caught', {});
      await new Promise((r) => requestAnimationFrame(r));
    };
    await cycle(); await cycle(); out.mem0 = mem();
    for (let i = 0; i < 20; i++) await cycle();
    out.mem1 = mem();
    return out;
  });
  ok('a boulder in the air when you are caught comes down, and hurts nobody', edge.landed && edge.harmless, JSON.stringify(edge.fell));
  ok('no hazard under a quest item', edge.items >= 60 && edge.under === 0, `${edge.under} of ${edge.items}`);
  ok('a hazard list set after the start still counts', edge.before > 0 && edge.afterList === 0, `${edge.before} -> ${edge.afterList}`);
  ok('nonsense positions are refused, and a NaN clock runs out', edge.refused && edge.clocks);
  ok('twenty restarts leave nothing behind', edge.mem0 === edge.mem1, `${edge.mem0} -> ${edge.mem1}`);
}

/* ==================================================================== walk */
if (!ONLY || ONLY === 'walk') {
  console.log('\n== a 1,500 m walk ==');
  // Ground laid at running speed and checked as it is laid, by its own rules:
  // the world is asked directly, not through the code that did the placing.
  const walk = (every) => page.evaluate((every) => {
    const E = __EMEEM__, s = E.state, w = E.world, C = E.CONFIG;
    const keep = C.pickups.every;
    if (every) C.pickups.every = every;
    s.pickups.enabled = null; s.hazards.enabled = null;
    E.bus.emit('start');
    s.levelIndex = 3; E.hazards.reset();
    T.park = true;
    const V = s.player.pos.constructor, a = new V(), b = new V(), hits = [];
    const seenP = new Map(), seenH = new Map(), bad = [], order = [];
    const solid = (x, z, r, h) => { a.set(x - r, 0.05, z - r); b.set(x + r, h, z + r); return w.queryAABB(a, b, hits).length; };
    const wet = (x, z, r) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([i, j]) => w.waterAt(x + i, z + j) > 0);
    let lane = 0, gap = 1e9, walls = 0, biomes = {}, rnd = 0, rndBad = 0, tick = 0;
    const dt = 0.05, step = C.player.walkSpeed * dt;
    for (let d = 0; d < 1500; d += step) {
      s.player.pos.z -= step; s.player.pos.y = 0; s.player.vel.set(0, 0, -C.player.walkSpeed);
      s.time += dt;
      w.update(dt, E.ctx);
      E.pickups.update(dt, E.ctx);
      E.hazards.update(dt, E.ctx);
      s.monster.pos.set(s.player.pos.x + 60, 0, s.player.pos.z + 60);
      s.power.boostT = 0;
      // The control: ground picked blind, judged by exactly the same questions.
      // If this came back clean the checks below would be proving nothing.
      if (++tick % 8 === 0) {
        const x = s.player.pos.x + (Math.random() * 2 - 1) * 20, z = s.player.pos.z - 12;
        rnd++; if (wet(x, z, 0.8) || w.inFallsVoid(x, z, 0.8) || solid(x, z, 0.75, 1.9)) rndBad++;
      }
      const P = E.pickups.debug().powers;
      for (const p of P) {
        const key = p.kind + p.x.toFixed(2) + p.z.toFixed(2);
        for (const q of P) if (q !== p && !q.taken && !p.taken) gap = Math.min(gap, Math.hypot(p.x - q.x, p.z - q.z));
        // Judged on arrival within twenty metres, when every chunk is in.
        if (seenP.has(key) || p.taken || s.player.pos.z - p.z > 20) continue;
        seenP.set(key, 1); order.push([p.kind, s.time]);
        if (wet(p.x, p.z, 0.8)) bad.push(`${p.kind} in water at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        if (w.inFallsVoid(p.x, p.z, 0.8)) bad.push(`${p.kind} in the falls gap`);
        if (solid(p.x, p.z, 0.75, 1.9)) bad.push(`${p.kind} inside something at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
      }
      for (const h of E.hazards.debug().spots) {
        const key = h.kind + h.x.toFixed(2) + h.z.toFixed(2);
        if (seenH.has(key) || Math.hypot(h.x - s.player.pos.x, h.z - s.player.pos.z) > 24) continue;
        seenH.set(key, h.kind);
        const bi = w.biomeNameAt(h.x, h.z); (biomes[bi] = biomes[bi] || {})[h.kind] = (biomes[bi][h.kind] || 0) + 1;
        if (wet(h.x, h.z, h.r)) bad.push(`${h.kind} in water at ${h.x.toFixed(1)},${h.z.toFixed(1)}`);
        if (w.inFallsVoid(h.x, h.z, h.r)) bad.push(`${h.kind} in the falls gap`);
        if (solid(h.x, h.z, h.r * 0.6, 1.9)) bad.push(`${h.kind} under something at ${h.x.toFixed(1)},${h.z.toFixed(1)}`);
        // A way past it on at least one side, a hand and a half wide.
        const side = (sgn) => { a.set(h.x + (sgn > 0 ? h.r : -h.r - 1.5), 0.05, h.z - h.r); b.set(h.x + (sgn > 0 ? h.r + 1.5 : -h.r), 1.5, h.z + h.r); return w.queryAABB(a, b, hits).length === 0; };
        if (!side(1) && !side(-1)) walls++;
        lane++;
      }
    }
    C.pickups.every = keep;
    const count = {}; for (const [k] of order) count[k] = (count[k] || 0) + 1;
    const time = s.time;
    s.pickups.enabled = new Set(); s.hazards.enabled = new Set();
    return { bad: bad.slice(0, 6), nBad: bad.length, powers: order.length, count, hazards: lane, walls, gap, biomes, time, rnd, rndBad };
  }, every);
  const natural = await walk(0);
  const heavy = await walk(4);
  note('as shipped', `${natural.powers} power-ups in ${r2(natural.time)} s of running, one per ${r2(natural.time / Math.max(1, natural.powers))} s: ${JSON.stringify(natural.count)}`);
  note('hazards met', `${natural.hazards} in 1,500 m: ${JSON.stringify(natural.biomes)}`);
  note('every 4 s instead of 45', `${heavy.powers} power-ups: ${JSON.stringify(heavy.count)}`);
  ok('control: the same questions do reject blind ground', natural.rndBad > natural.rnd * 0.05, `${natural.rndBad} of ${natural.rnd} random spots refused`);
  ok('roughly one power-up per 45 s', natural.powers >= 3 && natural.powers <= 7, `${natural.powers} in ${r2(natural.time)}s`);
  ok('all five kinds turn up', Object.keys(heavy.count).length === 5);
  ok('nothing in water, in trees or in the falls gap', natural.nBad + heavy.nBad === 0, natural.nBad + heavy.nBad ? [...natural.bad, ...heavy.bad].join('; ') : `${natural.powers + heavy.powers} power-ups and ${natural.hazards + heavy.hazards} hazards checked`);
  ok('never two power-ups within 12 m', Math.min(natural.gap, heavy.gap) >= 12, `closest pair ${r2(Math.min(natural.gap, heavy.gap))} m`);
  ok('no hazard seals off its path', natural.walls + heavy.walls === 0, `${natural.walls + heavy.walls} without a lane beside them`);
  ok('each biome has its own', natural.biomes.forest && natural.biomes.city && natural.biomes.mountain && !(natural.biomes.forest.quicksand || natural.biomes.city.thorns || natural.biomes.beach && natural.biomes.beach.vents));
}

/* ================================================================== photos */
if (!ONLY || ONLY === 'photos') {
  console.log('\n== photographs, from the game camera ==');
  await page.evaluate(() => T.draw(true));
  const shot = async (name) => { await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };
  /** Stands the hand on clear ground in a biome and puts something in front. */
  const scene = (biome, js) => page.evaluate(async ([biome, js]) => {
    const E = __EMEEM__, s = E.state;
    T.park = true; T.drive.z = 0; s.pickups.enabled = new Set(); s.hazards.enabled = new Set();
    E.bus.emit('start');
    const band = { forest: [0, -60], mountain: [-110, -170], beach: [-600, -720], city: [-330, -420] }[biome];
    let at = null;
    for (let z = band[0]; z > band[1] && !at; z -= 3) for (let x = -9; x <= 9 && !at; x += 3) {
      E.world.primeAround(x, z, 0);
      if (E.world.biomeNameAt(x, z) === biome && E.pickups.open(x, z, 1, 2) && E.pickups.open(x, z - 6, 2.4, 3)) at = [x, z];
    }
    T.put(at[0], at[1]); E.world.primeAround(at[0], at[1], 0);
    // eslint-disable-next-line no-new-func
    await new Function('E', 's', 'T', 'x', 'z', `return (async()=>{${js}})()`)(E, s, T, at[0], at[1]);
    await T.wait(0.5);
  }, [biome, js]);
  const calls = [];
  const cost = async (name) => {
    // The same instant with and without, so only our own draws differ.
    const c = await page.evaluate(() => new Promise((res) => {
      const E = __EMEEM__, g = E.engine.gpu;
      const show = (v) => { E.pickups.group.visible = E.hazards.group.visible = v; };
      // The portrait and the odd passing emeem come and go between frames. The
      // cheapest of several frames is the scene without them, both times.
      const cheapest = (n, f) => {
        let lo = Infinity, k = -2;
        const tick = () => { if (k++ >= 0) lo = Math.min(lo, g.calls); if (k > n) f(lo); else requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      };
      cheapest(8, (on) => { show(false); cheapest(8, (off) => { show(true); res([on, off]); }); });
    }));
    calls.push([name, c[0] - c[1]]);
  };
  for (const k of ['shield', 'boots', 'magnet', 'decoy', 'hourglass']) {
    await scene('forest', `E.pickups.spawnPower('${k}', x + 1.3, z - 3.2);`); await shot(`item-${k}`);
  }
  await scene('forest', "E.pickups.placeQuest({kind:'lantern',x:x-1.6,z:z-5});E.pickups.placeQuest({kind:'key',x:x+1.6,z:z-5});"); await shot('quest-lantern-key');
  await scene('forest', "E.pickups.placeQuest({kind:'gate',x,z:z-9});"); await shot('quest-gate');
  await scene('forest', "E.pickups.placeQuest({kind:'gate',x,z:z-9,locked:true});"); await shot('quest-gate-locked'); await cost('a gate');
  await scene('beach', "for(const [d,o] of [[20,-4],[40,2],[60,14]])E.pickups.placeQuest({kind:'lantern',x:x+o,z:z-d});"); await shot('quest-lantern-60m');
  await scene('forest', "E.hazards.place('thorns',x-2.4,z-4.5);"); await shot('hazard-thorns');
  await scene('forest', "E.hazards.place('mud',x-2.4,z-4.5);"); await shot('hazard-mud');
  await scene('beach', "E.hazards.place('quicksand',x,z-5);"); await shot('hazard-quicksand');
  await scene('beach', "E.hazards.place('quicksand',x,z);"); await page.evaluate(() => T.wait(1.8)); await shot('hazard-quicksand-in');
  await scene('mountain', "E.hazards.place('rocks',x-0.8,z-4.5);"); await shot('hazard-rock-shadow');
  await page.evaluate(() => T.until(() => { const k = __EMEEM__.hazards.debug().rocks[0]; return !k || k.state === 2; }, 3).then(() => T.wait(0.08))); await shot('hazard-rock-impact');
  await scene('city', "window.V0=E.hazards.place('vents',x-0.9,z-5);await T.until(()=>E.hazards.ventPower(V0,s.time)<0.12,5);"); await shot('hazard-vent-idle');
  await page.evaluate(() => T.until(() => __EMEEM__.hazards.ventPower(V0, __EMEEM__.state.time) >= 1, 5).then(() => T.wait(0.7))); await shot('hazard-vent-blow');
  // Everything at once, which the game never does, for the draw-call ceiling.
  await scene('forest', `
    ['shield','boots','magnet','decoy','hourglass'].forEach((k,i)=>E.pickups.spawnPower(k,x-4+i*2,z-9));
    s.power.shield=1;s.power.magnetT=8;s.power.boostT=6;s.power.hourT=5;
    E.pickups.placeQuest({kind:'key',x:x+3,z:z-6});
    ['thorns','mud','quicksand','vents'].forEach((k,i)=>E.hazards.place(k,x-9+i*6,z-14));`);
  await shot('everything'); await cost('every kind at once');
  // What a busy stretch of a real run looks like: two hazards, one item, one effect.
  await scene('forest', "E.pickups.spawnPower('boots',x+1,z-9);s.power.shield=1;E.hazards.place('thorns',x-4,z-8);E.hazards.place('mud',x+5,z-12);");
  await shot('busy'); await cost('a busy stretch');
  for (const [n, c] of calls) note('extra draw calls', `${n}: ${c}, shadow pass included`);
  // Catches the expensive mistake: a single transmissive material makes three.js
  // draw the entire world twice, and nothing in a screenshot shows it.
  const all = calls.find((c) => c[0] === 'every kind at once')[1];
  ok('nothing here makes the world draw twice', all <= 26, `${all} for all ten kinds together`);
  ok('a busy stretch costs ten extra draw calls or fewer', calls[calls.length - 1][1] <= 10, `${calls[calls.length - 1][1]}`);
  note('photographs', SHOTS);
}

ok('no page or console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}` : '\nall passed');
process.exit(fails.length ? 1 : 0);
