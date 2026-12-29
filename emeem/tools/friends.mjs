/**
 * EMEEM - the grown-up and the kid who stroll by and wave, verified in the
 * real game.
 *
 * What they do takes minutes of play to see, and at software-rendered frame
 * rates a minute of play takes ten. So the page's frame loop is held and handed
 * its clock by this file: every frame is the real frame, with the real
 * simulation in it, but the only ones drawn are the ones something is measured
 * in. All times below are GAME time.
 *
 * Usage: node tools/friends.mjs [--url http://127.0.0.1:4199/] [--tall]
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const _u = process.argv.indexOf('--url');
const URL = (_u >= 0 && process.argv[_u + 1]) || 'http://127.0.0.1:4199/';
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
// A phone on its side, which is how it is played. --tall is the narrow window
// somebody on a computer might have, which is the hardest to be seen in.
const page = await browser.newPage({ viewport: process.argv.includes('--tall') ? { width: 390, height: 844 } : { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.addInitScript(() => {
  window.__held = null;
  window.requestAnimationFrame = (f) => { window.__held = f; return 0; };
});
await page.goto(URL + (URL.includes('?') ? '&' : '?') + 'q=1&post=0', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 120000, polling: 100 });

await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends;
  const draw = E.engine.render;
  let now = performance.now();
  const T = window.__T = {
    /** One frame of the game, `dt` later than the last. Not drawn unless asked. */
    step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
    draw,
    key(code, down) { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); },
    /** A fresh run somewhere, standing still, with the Protector kept well away. */
    fresh(x, z) { S.spawn.x = x; S.spawn.z = z; E.startRun(); S.spawn.x = S.spawn.z = 0; T.halt(); T.calm(); },
    calm() { S.monster.pos.set(S.player.pos.x, S.monster.pos.y, S.player.pos.z + 45); S.monster.vel.set(0, 0, 0); },
    /** Runs forward the way a player does: hops what can be hopped (the beach is
     *  all dunes, and they are there to be jumped), steps round what cannot. */
    stuck: 0,
    onward() {
      T.key('KeyW', true); T.stuck = S.player.vel.z > -2 ? T.stuck + 1 : 0;
      T.key('Space', T.stuck % 8 > 0 && T.stuck % 8 < 5);
      if (T.stuck > 24) { S.player.pos.x += 1.2; T.stuck = 0; }
    },
    halt() { T.key('KeyW', false); T.key('Space', false); T.stuck = 0; },
    /** On the picture, not merely in front of the camera. */
    onScreen(f) {
      const v = new E.ctx.THREE.Vector3(f.x, f.y + 1.2, f.z).project(E.engine.camera);
      return f.visible && Math.abs(v.x) < 0.97 && Math.abs(v.y) < 1 && v.z < 1;
    },
    /** And with nothing standing in between, from his chest to the camera. */
    inView(f) {
      if (!T.onScreen(f)) return false;
      const c = E.engine.camera.position;
      for (let q = 1; q < 40; q++) {
        const k = q / 40, x = f.x + (c.x - f.x) * k, y = f.y + 1.2 + (c.y - f.y - 1.2) * k, z = f.z + (c.z - f.z) * k;
        if (E.world.sampleGroundY(x, z) > y) return false;       // over the top of a dune
        if (E.world.queryAABB({ x: x - 0.05, y: y - 0.05, z: z - 0.05 }, { x: x + 0.05, y: y + 0.05, z: z + 0.05 }, T.hits).length) return false;
      }
      return true;
    },
    folk(i) { return [i.grownup, i.kid].filter((f) => f.visible); },
    /** Is somebody standing in a rock or a bush? Those have no collider to ask.
     *  Fallen branches are left out: long and thin, a circle round one is mostly air. */
    inClutter(f) {
      const P = E.world.props;
      for (const name in P.kinds) {
        if (!/^(bush|shrub|crate|tyre|bench|hydrant|bin1|trash|carton|rock)/.test(name) || !P.info[name]) continue;
        const half = Math.max(P.info[name].size[0], P.info[name].size[2]) / 2;
        for (const m of [P.kinds[name].near.mesh, P.kinds[name].far.mesh]) {
          const a = m.instanceMatrix.array;
          for (let i = 0; i < m.count; i++) {
            const o = i * 16, wide = Math.hypot(a[o], a[o + 2]) * half;
            if (wide > 0.25 && Math.hypot(a[o + 12] - f.x, a[o + 14] - f.z) < wide * 0.7) return name;
          }
        }
      }
      return '';
    },
    hits: [],
    inSomething(f) { E.world.queryAABB({ x: f.x - 0.2, y: 0.1, z: f.z - 0.2 }, { x: f.x + 0.2, y: 1.6, z: f.z + 0.2 }, T.hits); return T.hits.length > 0; },
  };
  void F;
});

// ------------------------------------------------------------------- arriving
console.log('\n== they turn up ==');
const coming = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T;
  const first = [], gaps = [], missed = [];
  for (let r = 0; r < 4; r++) {
    T.fresh(r * 9 - 14, -r * 9);
    let left = null, waved = 0;
    while (S.time < 140) {
      if (r % 2) T.onward();
      T.calm(); T.step();
      const i = F.info();
      if (i.active && i.visits === 1 && first.length === r) first.push(S.time);
      if (!i.active && i.visits === 1 && left === null) { left = S.time; waved = i.waves; }
      if (i.visits === 2) { (waved ? gaps : missed).push(S.time - left); break; }
      if (r % 2 && i.visits === 1 && !i.active) break;           // the runner is only here for the first
    }
  }
  T.halt();
  return { first, gaps, missed };
});
ok('they turn up in every run', coming.first.length === 4, `${coming.first.length} of 4`);
ok('the first time is within about 12 to 25 seconds', coming.first.every((t) => t > 11.5 && t < 25.5), coming.first.map((t) => t.toFixed(1)).join(', ') + ' s');
// Sooner if something stood in the way and there never was a wave.
ok('and they are back within 25 to 60 seconds', coming.gaps.length + coming.missed.length === 2 && coming.gaps.every((t) => t > 24 && t < 61) && coming.missed.every((t) => t > 2 && t < 40),
  coming.gaps.map((t) => t.toFixed(1) + ' s after a wave').concat(coming.missed.map((t) => t.toFixed(1) + ' s after a visit without one')).join(', '));

// ---------------------------------------------------------- walking and waving
console.log('\n== the visit, in all four places, standing and running ==');
// Where to start for the meeting to be in each. The first beach is nearly all
// lake, so it is the second one. The game is asked afterwards where they stood.
const PLACES = [['forest', 0, 0], ['mountain', -165, -142], ['beach', -640, -618], ['city', -345, -342]];
const ran = { came: 0, seen: 0 };
for (const running of [false, true]) {
  for (const [name, still, moving] of PLACES) {
    const z = running ? moving : still;
    const r = await page.evaluate(({ z, running }) => {
      const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, P = F.people;
      const o = { came: 0, seen: [], far: 0, near: 99, hit: 0, wet: 0, drift: 0, climbed: 0, facing: 0, both: 0, inFront: 0, entered: 0, haze: 0, unseen: 0, clutter: '', phases: '', floor: 0, high: 0, steps: 0, where: [] };
      const v = new E.ctx.THREE.Vector3();
      for (let n = 0; n < 3; n++) {
        T.fresh([-22, 6, 27][n], z);
        for (let k = 0; k < 60; k++) { T.calm(); if (running) T.onward(); T.step(); }
        let came = false;
        for (let k = 0; k < 40 && !came; k++) { came = F.visit({ who: 'both' }); if (running) T.onward(); T.calm(); T.step(); }
        if (!came) continue;
        o.came++;
        // Past the edge of the screen; or, where both sides are walled off, out
        // of the haze: a long way ahead and still quite invisible.
        const e = F.info();
        if (!T.onScreen(e.grownup)) o.entered++; else if (e.fade < 0.1 && S.player.pos.z - e.from.z > 20) o.haze++;
        let at = '', was = ''; let seen = 0; const planted = [null, null, null, null];
        for (let k = 0; k < 1500 && F.info().active; k++) {
          if (running) T.onward();
          T.calm(); T.step();
          const i = F.info();
          if (!i.active) break;
          if (!o.phases.endsWith(i.phase)) o.phases += ' ' + i.phase;
          for (const f of T.folk(i)) {
            if (T.inSomething(f)) o.hit++;
            if (E.world.waterAt(f.x, f.z) > 0 || E.world.inFallsVoid(f.x, f.z, 0)) o.wet++;
          }
          // A shoe that is on the ground stays where it was put: the ball of
          // the foot as DRAWN, from the skeleton, for as long as it is down.
          // (While the heel is landing the ball is still on its way to the floor.)
          [P.grownup, P.kid].forEach((who, w) => who.foot.forEach((f, q) => {
            const s = w * 2 + q;
            who.mesh.updateMatrixWorld(true);
            v.setFromMatrixPosition(who.bone[q ? 'toeR' : 'toeL'].matrixWorld);
            // Above the sand it is over, which on a beach is not level.
            const up = v.y - 0.018 - E.world.sampleGroundY(v.x, v.z), sand = E.world.sampleGroundY(f.x, f.z);
            o.climbed = Math.max(o.climbed, sand);
            if (sand > 0.01) { o.sandFloor = Math.min(o.sandFloor || 0, up); if (!f.air && f.py <= 0.001 && f.pitch >= 0) o.sandHigh = Math.max(o.sandHigh || 0, up); } else o.floor = Math.min(o.floor, up);
            if (f.air || f.pitch < 0 || f.py > 0.001) { planted[s] = null; return; }
            if (!planted[s]) planted[s] = [v.x, v.z];
            o.steps++;
            if (sand <= 0.01) o.high = Math.max(o.high, up);
            o.drift = Math.max(o.drift, Math.hypot(v.x - planted[s][0], v.z - planted[s][1]));
          }));
          // The arm goes up while they can be seen. (You may still swerve away.)
          if (i.phase !== was) { if (i.phase === 'wave' && !T.onScreen(i.grownup)) o.unseen++; was = i.phase; }
          if (i.phase === 'wave' && i.t > 0.8 && i.t < 0.84) for (const f of T.folk(i)) { const c = T.inClutter(f); if (c) o.clutter += ' ' + c; }
          if (i.grownup.waving > 0.6 && T.inView(i.grownup)) {
            seen += 1 / 30; at = E.world.biomeNameAt(i.grownup.x, i.grownup.z);
            const d = S.player.pos.z - i.grownup.z; o.far = Math.max(o.far, d); o.near = Math.min(o.near, d);
            const c = E.engine.camera.position, to = Math.atan2(c.x - i.grownup.x, c.z - i.grownup.z) - i.grownup.h;
            o.facing = Math.max(o.facing, d > 6 ? Math.abs(Math.atan2(Math.sin(to), Math.cos(to))) : 0);
            if (i.kid.waving > 0.6) o.both += 1 / 30;
          }
        }
        o.seen.push(+seen.toFixed(1)); o.where.push(at);
      }
      T.halt();
      return o;
    }, { z, running });
    const how = running ? 'running' : 'standing';
    const long = r.seen.filter((t) => t >= (running ? 1.0 : 2.5)).length;
    if (running) { ran.came += r.came; ran.seen += long; }
    ok(`${name}, ${how}: they come, and the wave is seen`,
      r.came >= 2 && long >= (running ? 1 : Math.max(2, r.came - 1)) && r.unseen === 0 && r.where.every((w) => !w || w === name),
      `${r.came} of 3 came, waving in plain view for ${r.seen.join(', ')} s, ${r.far.toFixed(0)} to ${r.near.toFixed(0)} m ahead, in ${[...new Set(r.where)].join('/')}${r.unseen ? `, ${r.unseen} begun off screen` : ''}`);
    ok(`${name}, ${how}: clear of everything solid, and of the water`, r.hit === 0 && r.wet === 0 && !r.clutter,
      `${r.hit} frames in something, ${r.wet} in the wet, ${r.clutter ? 'standing in' + r.clutter : 'nobody standing in a rock or a bush'}`);
    ok(`${name}, ${how}: planted feet stay planted`, r.steps > 300 && r.drift < 0.035 && r.floor > -0.02 && r.high < 0.03,
      `the ball of the foot moves at most ${(r.drift * 1000).toFixed(0)} mm while it is down, and stays within ${(-r.floor * 1000).toFixed(0)} mm below and ${(r.high * 1000).toFixed(0)} mm above the floor`);
    if (r.climbed > 0.05) {
      ok(`${name}, ${how}: over the dunes and not through them`, r.sandFloor > -0.07 && r.sandHigh < 0.09,
        `up to ${r.climbed.toFixed(2)} m, shoes at most ${(-r.sandFloor * 100).toFixed(0)} cm into the sand and ${(r.sandHigh * 100).toFixed(0)} cm off it`);
    }
    if (!running) {
      ok(`${name}: they walk in from off screen, turn to you, and wave together`, r.entered + r.haze === r.came && r.entered >= r.came - 1 && r.facing < 0.75 && r.both > 2 && /stroll.*turn.*wave.*leave/.test(r.phases),
        `${r.entered} of ${r.came} from off screen${r.haze ? ` and ${r.haze} out of the haze` : ''}, at most ${(r.facing * 57.3).toFixed(0)} degrees off, both waving ${r.both.toFixed(1)} s,${r.phases.slice(0, 40)}`);
    }
  }
}

// The runner is blind, and now and then puts a house or a dune between himself
// and them just as they arrive. Then they keep their arms down and come again
// soon. Any one place may be unlucky, so how often it works is asked of them all.
ok('running past, three waves in four are seen for a second or more', ran.came >= 10 && ran.seen >= ran.came * 0.75, `${ran.seen} of ${ran.came}`);

// Stop dead while they are still a long way off, and the wave must not be
// thrown away on somebody fifty metres back.
const halted = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, o = { tries: 0, near: [] };
  for (let n = 0; n < 5; n++) {
    T.fresh(n * 11 - 20, -8 * n);
    for (let k = 0; k < 60; k++) { T.calm(); T.onward(); T.step(); }
    if (!F.visit({ who: 'both' }) || S.player.pos.z - F.info().from.z < 40) continue;
    T.halt(); o.tries++;
    let best = 999;
    for (let k = 0; k < 1500; k++) {
      T.calm(); T.step();
      // Either of them: the second time it may be the kid on his own.
      for (const f of T.folk(F.info())) if (f.waving > 0.6 && T.onScreen(f)) best = Math.min(best, S.player.pos.z - f.z);
      if (best < 999 && !F.info().active) break;
    }
    o.near.push(+best.toFixed(0));
  }
  return o;
});
ok('stop while they are far off, and they still come and wave from close by', halted.tries >= 3 && halted.near.every((d) => d < 30), `${halted.near.join(', ')} m away`);

// Nobody runs dead straight. On a slant, and square across the picture, they
// have to be met where you will be; and wherever they start from, it must not be
// in the middle of the screen. Trees being where they are, not every one can be
// lucky; planned for somebody running straight, none of the sixteen were.
const askew = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, o = { slant: [0, 0], side: [0, 0], back: 0, thin: 0 };
  const run = (keys, how) => {
    for (let n = 0; n < 8; n++) {
      T.fresh(n * 9 - 30, -11 * n);
      const turn = n & 1 ? 'KeyA' : 'KeyD', all = keys.map((k) => (k === 'turn' ? turn : k));
      for (const k of all) T.key(k, true);
      let was = 0, seen = 0, stuck = 0;
      while (S.time < 45) {
        const x = S.player.pos.x, z = S.player.pos.z;
        T.calm(); T.step();
        stuck = Math.hypot(S.player.pos.x - x, S.player.pos.z - z) < 0.06 ? stuck + 1 : 0;
        T.key('Space', stuck % 8 > 0 && stuck % 8 < 5);
        if (stuck > 24) { if (how === 'side') S.player.pos.z -= 1.3; else S.player.pos.x += 1.3; stuck = 0; }
        const i = F.info();
        if (i.visits !== was) { was = i.visits; if (T.folk(i).some((f) => T.onScreen(f)) && i.fade > 0.1) o.thin++; if (how === 'back') o.back++; }
        const who = T.folk(i)[0];
        if (who && who.waving > 0.6 && T.inView(who)) seen += 1 / 30;
      }
      if (how !== 'back') { o[how][0]++; if (seen >= 1) o[how][1]++; }
      for (const k of all) T.key(k, false);
      T.key('Space', false);
    }
  };
  run(['KeyW', 'turn'], 'slant'); run(['turn'], 'side'); run(['KeyS'], 'back');
  return o;
});
ok('on a slant, and square across, the wave is still seen', askew.slant[1] >= 2 && askew.side[1] >= 2 && askew.slant[1] + askew.side[1] >= 7, `${askew.slant[1]} of ${askew.slant[0]} on a slant, ${askew.side[1]} of ${askew.side[0]} sideways, within 45 s`);
ok('nobody ever starts from the middle of the picture', askew.thin === 0, `${askew.thin} out of thin air`);
// Backed up against a tree you are standing still, and they may well come then.
ok('and nobody comes and goes, over and over, while you back away', askew.back <= 16, `${askew.back} visits in 8 runs`);

// Go off to one side just as they arrive, and they must not stand there waving
// at nobody past the edge of the picture.
const veered = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, o = { tries: 0, blind: 0, back: 0 };
  for (let n = 0; n < 6; n++) {
    T.fresh(n * 9 - 22, -7 * n);
    for (let k = 0; k < 40; k++) { T.calm(); T.step(); }
    if (!F.visit()) continue;
    for (let k = 0; k < 30; k++) { T.calm(); T.step(); }
    const go = F.info().stand.x > S.player.pos.x ? -1 : 1;
    o.tries++;
    let was = '';
    for (let k = 0; k < 700 && F.info().active; k++) {
      // Ten metres clear of where they are going, and coming back in half of them.
      const want = F.info().stand.x + go * (n % 2 && k > 240 ? 2.5 : 13);
      S.player.pos.x += Math.max(-0.3, Math.min(0.3, want - S.player.pos.x));
      T.calm(); T.step();
      const i = F.info();
      if (i.phase !== was) {
        was = i.phase;
        if (was === 'wave') { if (T.folk(i).some((f) => T.onScreen(f))) o.back++; else o.blind++; }
      }
    }
  }
  return o;
});
ok('veer away, and nobody waves from off the edge of the screen', veered.tries >= 4 && veered.blind === 0, `${veered.blind} of ${veered.tries} waved unseen, ${veered.back} waved when you came back`);

// -------------------------------------------------------------- the Protector
console.log('\n== never in danger ==');
const chase = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, L = E.CONFIG.levels;
  const o = { runs: 0, gap: 99, picked: 99, jogged: 0, hit: 0, hidden: 0, worst: '' };
  for (let r = 0; r < 14; r++) {
    T.fresh((r * 13) % 50 - 25, [0, -165, -640, -345][r % 4]);
    for (let k = 0; k < 30; k++) { T.calm(); T.step(); }
    // Chosen with it standing nearby, to see that the place keeps its distance.
    S.monster.pos.set(S.player.pos.x + 6, S.monster.pos.y, S.player.pos.z - 9);
    const at = { x: S.monster.pos.x, z: S.monster.pos.z };
    if (F.visit()) { const i = F.info(); o.picked = Math.min(o.picked, Math.hypot(i.stand.x - at.x, i.stand.z - at.z), Math.hypot(i.from.x - at.x, i.from.z - at.z)); }
    T.calm();
    if (!F.info().active && !F.visit()) continue;
    const lv = L[r % L.length], a = r * 2.399;
    let on = false, jogged = false;
    for (let k = 0; k < 900; k++) {
      const i = F.info();
      if (!i.active) { o.hidden++; break; }
      const who = r & 1 && i.kid.visible ? i.kid : T.folk(i)[0], M = S.monster;
      if (!on && (i.phase === 'wave' || (r % 3 === 0 && i.age > 2.5))) { on = true; o.runs++; M.pos.x = who.x + Math.sin(a) * 15; M.pos.z = who.z + Math.cos(a) * 15; }
      if (!on) T.calm();
      else {                                    // straight at them, which it never does by itself
        const dx = who.x - M.pos.x, dz = who.z - M.pos.z, d = Math.hypot(dx, dz) || 1;
        M.vel.x = (dx / d) * lv.speed; M.vel.z = (dz / d) * lv.speed; M.pos.x += M.vel.x / 30; M.pos.z += M.vel.z / 30;
      }
      S.monster.scale = lv.scale; S.score = lv.score;
      T.step();
      if (S.phase !== 'playing') S.phase = 'playing';
      if (!on) continue;
      const j = F.info();
      if (!j.active) { o.hidden++; break; }
      for (const f of T.folk(j)) {
        const gap = Math.hypot(f.x - S.monster.pos.x, f.z - S.monster.pos.z) - 1.84 * S.monster.scale - 0.3;   // its arms, not its box
        if (gap < o.gap) { o.gap = gap; o.worst = `size ${S.monster.scale.toFixed(2)} at ${lv.speed} m/s`; }
        if (T.inSomething(f)) o.hit++;
        if (f.jog > 0.5) jogged = true;
      }
    }
    if (jogged) o.jogged++;
  }
  // And simply put down beside them, which the game can do when it brings the
  // Protector back after a fall: gone in that very frame, before it is drawn.
  o.dropped = 0; o.vanished = 0;
  for (let r = 0; r < 4; r++) {
    S.score = 0; T.fresh(r * 11 - 16, 0);
    for (let k = 0; k < 30; k++) { T.calm(); T.step(); }
    if (!F.visit()) continue;
    for (let k = 0; k < 90; k++) { T.calm(); T.step(); }
    const i = F.info(); if (!i.active) continue;
    const f = T.folk(i)[0];
    o.dropped++;
    S.monster.pos.x = f.x + 0.8; S.monster.pos.z = f.z + 0.4; T.step();
    if (!F.info().active && !F.group.visible) o.vanished++;
  }
  S.score = 0;
  return o;
});
ok('a place near the Protector is never chosen', chase.picked >= 7, `nearest ${chase.picked.toFixed(1)} m`);
ok('driven straight at them, it never overlaps either of them', chase.runs >= 8 && chase.gap > 0.3, `${chase.runs} tries, closest ${chase.gap.toFixed(2)} m clear, ${chase.worst}`);
ok('they jog out of its way, and not into anything', chase.jogged >= chase.runs * 0.7 && chase.hit === 0, `${chase.jogged} of ${chase.runs} jogged, ${chase.hit} frames in something`);

ok('put down right beside them, it finds nobody there', chase.dropped >= 3 && chase.vanished === chase.dropped, `${chase.vanished} of ${chase.dropped}`);

// ------------------------------------------------------------- and the ground
const care = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, H = E.hazards, C = E.CONFIG.hazards;
  const o = { visits: 0, frames: 0, laid: 0, trod: '', rocks: 0, close: 99, prize: 0 }, was = S.hazards.enabled, every = C.rocks.every;
  S.hazards.enabled = new Set(['thorns', 'mud', 'quicksand', 'vents']);
  for (let n = 0; n < 16; n++) {
    T.fresh((n * 13) % 60 - 30, [0, -165, -640, -345][n % 4] - n);
    for (let k = 0; k < 30; k++) { T.calm(); T.step(); }
    if (!F.visit()) continue;
    o.visits++; o.laid += H.debug().spots.length;
    for (let k = 0; k < 900 && F.info().active; k++) {
      T.calm(); T.step(); o.frames++;
      for (const f of T.folk(F.info())) for (const s of H.debug().spots) if (Math.hypot(f.x - s.x, f.z - s.z) < s.r) o.trod = s.kind;
    }
  }
  // Rocks, ten times as often as they really come, on somebody who stands right
  // beside the two of them for as long as they are there.
  S.hazards.enabled = new Set(['rocks']); C.rocks.every = [0.2, 0.3];
  for (let n = 0; n < 6; n++) {
    T.fresh(n * 11 - 26, -165 - n * 3);
    for (let k = 0; k < 30; k++) { T.calm(); T.step(); }
    if (!F.visit()) continue;
    for (let k = 0; k < 900 && F.info().active; k++) {
      const i = F.info();
      if (i.phase === 'wave' || i.phase === 'leave') { const f = T.folk(i)[0]; S.player.pos.x += Math.max(-0.2, Math.min(0.2, f.x - S.player.pos.x)); S.player.pos.z += Math.max(-0.2, Math.min(0.2, f.z + 5 - S.player.pos.z)); }
      T.calm(); T.step();
      const d = H.debug().rocks; o.rocks = Math.max(o.rocks, d.length);
      for (const f of T.folk(F.info())) for (const q of d) o.close = Math.min(o.close, Math.hypot(f.x - q.x, f.z - q.z));
    }
  }
  S.hazards.enabled = was; C.rocks.every = every;
  return o;
});
ok('they walk round the brambles, the mud, the quicksand and the steam', care.visits >= 8 && care.laid > 10 && !care.trod, `${care.visits} visits, ${care.laid} patches about, ${care.trod || 'none trodden in'}`);
ok('no rock ever comes down near them', care.rocks > 0 && care.close > 1.9, `closest ${care.close.toFixed(1)} m, up to ${care.rocks} rocks at once`);

// ---------------------------------------------------------------- put away
console.log('\n== put away at once ==');
const away = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T;
  const start = () => { for (let n = 0; n < 6; n++) { T.fresh(n * 7, 0); for (let k = 0; k < 30; k++) { T.calm(); T.step(); } if (F.visit()) { for (let k = 0; k < 60; k++) { T.calm(); T.step(); } if (F.info().active) return true; } } return false; };
  const gone = () => !F.info().active && !F.group.visible && !F.info().grownup.visible && !F.info().kid.visible;
  const o = {};
  // Over the lip of the falls, from the visit straight into the cutscene.
  o.up1 = start();
  // They are out of sight a moment after the player is carried off to the lake,
  // and would be put away for that alone. So the step over the lip is a short
  // one, and it only counts if they were still about in the frame before it.
  const lip = -(E.world.lakeZ0 + E.world.lakeHalfZ);
  S.player.pos.set(0, 0, lip); S.player.vel.set(0, 0, 0); T.calm();
  while (E.world.waterAt(0, S.player.pos.z) > 0) S.player.pos.z -= 0.05;
  S.player.pos.z += 0.25; T.key('KeyW', true);
  for (let k = 0; k < 400 && S.phase === 'playing'; k++) { o.about = F.info().active; T.calm(); T.step(1 / 120); }
  o.fell = S.phase; o.fall = gone();
  let still = true;
  for (let k = 0; k < 60 && S.phase === 'falling'; k++) { T.step(); still = still && gone(); }
  o.fallStays = still; T.halt();
  // Caught in the middle of a wave.
  o.up2 = start();
  E.bus.emit('caught'); T.step();
  o.dead = gone() && S.phase === 'dead' && E.engine.isDeathCamera();
  for (let k = 0; k < 120; k++) T.step();
  o.deadStays = gone();
  // And a restart from the middle of one.
  o.up3 = start();
  E.startRun(); o.reset = gone(); T.step(); o.reset = o.reset && gone();
  return o;
});
ok('gone when the fall begins, and for all of it', away.up1 && away.about && away.fell === 'falling' && away.fall && away.fallStays,
  JSON.stringify({ aboutJustBefore: away.about, phase: away.fell, gone: away.fall, stays: away.fallStays }));
ok('gone in the same frame as the death camera, and for all of it', away.up2 && away.dead && away.deadStays);
ok('gone on a restart', away.up3 && away.reset);

// ------------------------------------------------------------ no part in play
console.log('\n== no part in the game ==');
const part = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T;
  const o = { frames: 0, changed: '', touched: 0, solid: 0 };
  const shot = () => JSON.stringify([S.score, S.phase, S.time, S.player.pos, S.player.vel, S.player.yaw, S.monster.pos, S.monster.vel, S.monster.yaw, S.stats, S.camera.shake, S.input]);
  for (let n = 0; n < 4; n++) {
    T.fresh(n * 8 - 12, -4 * n);
    for (let k = 0; k < 30; k++) { T.calm(); T.step(); }
    if (!F.visit({ who: 'both' })) continue;
    for (let k = 0; k < 500 && F.info().active; k++) {
      T.calm(); T.step();
      // Their own update, alone, between two looks at everything that counts.
      const a = shot(); F.update(1 / 240, E.ctx); const b = shot();
      if (a !== b) o.changed = 'state changed';
      o.frames++;
      const i = F.info();
      // Run him straight at them: nothing may stop him, and nobody is touched.
      if (i.phase === 'wave' && i.t > 0.4) {
        const f = i.grownup, dx = f.x - S.player.pos.x, dz = f.z - S.player.pos.z, d = Math.hypot(dx, dz);
        S.player.vel.x = (dx / d) * 7.2; S.player.vel.z = (dz / d) * 7.2; S.player.pos.x += S.player.vel.x / 30; S.player.pos.z += S.player.vel.z / 30;
        E.engine.snapCamera(S.player.pos);
      }
      for (const q of T.folk(F.info())) {
        if (F.info().fade > 0.15 && Math.hypot(q.x - S.player.pos.x, q.z - S.player.pos.z) < 0.85) o.touched++;
        if (E.world.queryAABB({ x: q.x - 0.1, y: 0.1, z: q.z - 0.1 }, { x: q.x + 0.1, y: 1.5, z: q.z + 0.1 }, T.hits).length) o.solid++;
      }
    }
  }
  return o;
});
ok('the score, the player and the Protector are exactly as they were', part.frames > 300 && !part.changed, `${part.frames} frames compared`);
ok('nothing solid about them, and the hand never goes through either', part.solid === 0 && part.touched === 0, `${part.touched} frames touching`);

// --------------------------------------------------------------------- cost
console.log('\n== what they cost ==');
const cost = await page.evaluate(() => {
  const E = window.__EMEEM__, F = E.friends, T = window.__T, g = E.engine.gpu;
  for (let n = 0; n < 8; n++) {
    T.fresh(n * 7, 0);
    for (let k = 0; k < 30; k++) { T.calm(); T.step(); }
    if (F.visit({ who: 'both' })) break;
  }
  for (let k = 0; k < 900 && F.info().phase !== 'wave'; k++) { T.calm(); T.step(); }
  for (let k = 0; k < 12; k++) { T.calm(); T.step(); }
  const shown = F.info();
  // The same frame drawn with them and without them.
  T.draw(); T.draw(); const a = { calls: g.calls, tris: g.triangles };
  F.group.visible = false; T.draw(); const b = { calls: g.calls, tris: g.triangles };
  F.group.visible = true;
  const t0 = performance.now();
  for (let k = 0; k < 400; k++) F.update(1 / 400, E.ctx);
  return { phase: shown.phase, calls: a.calls - b.calls, tris: a.tris - b.tris, ms: (performance.now() - t0) / 400 };
});
ok('at most 6 draw calls for the pair, shadows included', cost.phase === 'wave' && cost.calls >= 2 && cost.calls <= 6, `${cost.calls} calls`);
ok('at most 16,000 triangles for the pair, shadows included', cost.tris > 1000 && cost.tris <= 16000, `${cost.tris} triangles`);
console.log(`        ${cost.ms.toFixed(3)} ms a frame to move them, on this machine`);
const none = await page.evaluate(() => {
  const E = window.__EMEEM__, F = E.friends, T = window.__T, g = E.engine.gpu;
  E.startRun(); T.calm(); T.step(1 / 30, true);
  const a = g.calls; F.group.visible = false; T.draw(); return { a, b: g.calls, active: F.info().active };
});
ok('and nothing at all when they are not there', !none.active && none.a === none.b, `${none.a} calls against ${none.b}`);

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
