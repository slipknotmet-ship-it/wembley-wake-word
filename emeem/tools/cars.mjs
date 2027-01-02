/**
 * EMEEM - the cars you can drive, verified in the real game.
 *
 * The page's frame loop is held and handed its clock by this file, as in
 * friends.mjs, so nothing here waits for real time. The rules of driving are
 * measured on an empty plain with only the walls a check puts there; where the
 * cars stand, how you get out of one and what is on the way are measured in the
 * city itself.
 *
 * Usage: node tools/cars.mjs [--url http://127.0.0.1:4199/] [--only word]
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const arg = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : ''; };
const URL = arg('--url') || 'http://127.0.0.1:4199/';
const only = arg('--only');
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
let checks = 0;
const ok = (label, cond, detail = '') => {
  checks++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail !== '' ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail !== '' ? ': ' + detail : ''));
};
const part = (name) => { const on = !only || name.includes(only); if (on) console.log(`\n== ${name} ==`); return on; };
const f1 = (v) => (typeof v === 'number' ? v.toFixed(1) : String(v));
const f2 = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const errors = [];

async function open(query, viewport, before) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  if (before) await before(page);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.addInitScript(() => {
    // Everything that asks for a frame, in order: the game does, and so does the
    // touch pad when a run starts.
    window.__held = [];
    window.requestAnimationFrame = (f) => { window.__held.push(f); return 0; };
  });
  await page.goto(URL + (URL.includes('?') ? '&' : '?') + query, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && window.__held.length > 0, null, { timeout: 120000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, W = E.ctx.world, F = 1 / 120;
    const draw = E.engine.render;
    let now = performance.now();
    const events = [];
    for (const k of ['drive', 'undrive', 'crash', 'jump', 'caught', 'collect', 'powerup', 'hazard', 'quest']) E.bus.on(k, (e) => events.push({ k, e: e && { ...e, handle: undefined } }));
    const real = { box: W.queryAABB, water: W.waterAt, near: E.ctx.friends && E.ctx.friends.near };
    const T = window.__T = {
      F, events, real,
      count: (k) => events.filter((e) => e.k === k).length,
      /** One frame of the game. Not drawn unless asked. */
      step(dt = 1 / 30, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; const due = window.__held; window.__held = []; for (const f of due) f(now); E.engine.render = draw; },
      key(code, down) { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); },
      away() { S.monster.pos.set(S.player.pos.x, S.monster.pos.y, S.player.pos.z + 60); S.monster.vel.set(0, 0, 0); },
      fresh(x, z) { T.city(); E.cars.still = false; S.spawn.x = x; S.spawn.z = z; E.startRun(); S.spawn.x = S.spawn.z = 0; T.away(); E.cars.scan(); events.length = 0; },
      run(sec, dt = 1 / 60, fn) { for (let t = 0; t < sec - 1e-6; t += dt) { T.away(); if (fn && fn(t) === false) return t; T.step(dt); } return sec; },
      /** The stick, as a way across the screen: 0 is up it, + is to the LEFT. */
      stick(a) { if (a === null) { S.input.x = S.input.z = 0; } else { S.input.x = -Math.sin(a); S.input.z = Math.cos(a); } },
      /** Physics alone: only the car and, if asked, him. */
      sim(sec, fn, him) {
        const n = Math.round(sec * 120);
        for (let i = 0; i < n; i++) {
          if (fn && fn(i / 120, i) === false) return i / 120;
          S.time += F;
          E.player.fixedUpdate(F, E.ctx);
          if (him) E.monster.fixedUpdate(F, E.ctx);
          if (S.phase !== 'playing') return i / 120;
        }
        return sec;
      },
      /** An empty plain with only these in it: [x0, x1, z0, z1, top]. */
      plain(boxes = []) {
        const list = boxes.map((b) => ({ min: { x: b[0], y: 0, z: b[2] }, max: { x: b[1], y: b[4] || 3, z: b[3] } }));
        W.queryAABB = (lo, hi, out) => {
          out.length = 0;
          for (const src of [list, W.extras]) for (const b of src) {
            if (b.max.x > lo.x && b.min.x < hi.x && b.max.y > lo.y && b.min.y < hi.y && b.max.z > lo.z && b.min.z < hi.z) out.push(b);
          }
          return out;
        };
        W.waterAt = () => 0;
        if (real.near) E.ctx.friends.near = () => false;
      },
      city() { W.queryAABB = real.box; W.waterAt = real.water; if (real.near) E.ctx.friends.near = real.near; },
      /** At the wheel, at (x, z), pointing yaw, in the middle of a city. */
      drive(x = 6, z = -765, yaw = 0, boxes = []) {
        E.cars.still = false;
        T.fresh(6, -765);
        T.plain(boxes);
        E.cars.scan();
        E.cars.still = true;
        const c = E.cars.pool.find((q) => q.key);
        E.cars.place(E.cars.pool.indexOf(c), x, z, yaw);
        S.player.pos.set(x, 0, z);
        T.stick(null);
        T.sim(0.02);
        // The rest of them out of the way.
        for (const q of E.cars.pool) if (q.key && q !== c && q.mode === 'parked') E.cars.place(E.cars.pool.indexOf(q), x + 300, z + E.cars.pool.indexOf(q) * 9, 0);
        return c;
      },
      /** Where the good ones on the ground are. */
      sweets() {
        // Asked afresh every time: one has no kind until it has first been put out.
        return E.emeems.group.children.filter((o) => o.isMesh && o.visible && o.userData.kind !== 'amaam').map((o) => o.position);
      },
      /** Everything lying inside the outline of a car, good and bad alike. */
      buried() {
        let n = 0;
        for (const c of E.cars.pool) {
          if (!c.key || c.mode === 'driven') continue;
          const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
          for (const o of E.emeems.group.children) {
            if (!o.isMesh || !o.visible) continue;
            const dx = o.position.x - c.x, dz = o.position.z - c.z;
            if (Math.abs(-dx * s - dz * k) < 1.95 && Math.abs(dx * k - dz * s) < 0.82) n++;
          }
        }
        return n;
      },
      wrap: (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; },
    };
  });
  return page;
}

const page = await open('q=0&post=0', { width: 640, height: 300 });

// -------------------------------------------------------------- where they are
if (part('where they stand')) {
  const r = await page.evaluate(async () => {
    const E = window.__EMEEM__, S = E.state, T = window.__T;
    const out = { near: [], blocked: [], lane: [], wet: 0, odd: [], seen: 0, other: {}, colours: new Set() };
    // Three bands, every space within 130 m either side, in the world as built.
    for (const z0 of [-362, -746, -1130]) {
      const spots = new Map();
      for (let x = -130; x <= 130; x += 52) {
        T.fresh(x, z0 + 8);
        T.step(1 / 60);
        for (let i = 0; i < 40; i++) T.step(1 / 60);
        for (const c of E.cars.debug().cars) {
          const id = `${c.x.toFixed(1)},${c.z.toFixed(1)}`;
          if (spots.has(id)) continue;
          spots.set(id, c);
          out.colours.add(c.paint);
          if (Math.hypot(c.x - S.player.pos.x, c.z - S.player.pos.z) > 60) { spots.delete(id); continue; }
          const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
          const hit = [];
          const keep = E.world.extras.slice(); E.world.extras.length = 0;
          for (const a of [-1.3, 0, 1.3]) {
            T.real.box({ x: c.x - s * a - 1.0, y: 0.36, z: c.z - k * a - 1.0 }, { x: c.x - s * a + 1.0, y: 1.3, z: c.z - k * a + 1.0 }, hit);
            if (hit.length) out.blocked.push(id);
          }
          // Straight out of the space, the width of the car, for ten metres.
          for (let a = 2; a <= 10; a += 1) {
            T.real.box({ x: c.x - s * a - 0.85, y: 0.36, z: c.z - k * a - 0.85 }, { x: c.x - s * a + 0.85, y: 1.3, z: c.z - k * a + 0.85 }, hit);
            if (hit.length) { out.lane.push(`${id} at ${a} m`); break; }
          }
          E.world.extras.push(...keep);
          if (E.world.waterAt(c.x, c.z) > 0) out.wet++;
        }
      }
      const list = [...spots.values()];
      out.seen += list.length;
      for (const a of list) {
        let d = 99;
        for (const b of list) if (a !== b) d = Math.min(d, Math.hypot(a.x - b.x, a.z - b.z));
        if (Math.abs(a.x) < 100) out.near.push(d);
      }
    }
    for (const [name, z] of [['forest', 0], ['mountain', -165], ['beach', -640]]) {
      T.fresh(0, z);
      let most = 0;
      for (let i = 0; i < 40; i++) { T.step(1 / 60); most = Math.max(most, E.cars.debug().cars.length); }
      out.other[name] = most;
    }
    return { ...out, colours: out.colours.size };
  });
  ok('there are plenty of them', r.seen >= 20, `${r.seen} in three cities`);
  ok('the next one is 35 to 50 m away', r.near.every((d) => d >= 35 && d <= 50), `${f1(Math.min(...r.near))} to ${f1(Math.max(...r.near))} m`);
  ok('nothing stands in a parking space', r.blocked.length === 0, r.blocked.slice(0, 4).join(' ') || 'none of them');
  ok('and there is a clear way out of each', r.lane.length === 0, r.lane.slice(0, 4).join('; ') || '10 m ahead of every one');
  ok('none of them is in the water', r.wet === 0);
  ok('they come in four colours', r.colours === 4, r.colours);
  ok('and there is none in the forest, the mountains or on the beach', !r.other.forest && !r.other.mountain && !r.other.beach, JSON.stringify(r.other));

  const first = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T;
    // The city is a secret until you have been over the falls.
    T.fresh(0, -300);
    let early = 0;
    for (let i = 0; i < 40; i++) { T.step(1 / 60); early = Math.max(early, E.cars.debug().cars.length); }
    const lands = [];
    for (let x = -40; x <= 40; x += 8) {
      // Where the cutscene would put you down, from this far along the lip.
      let lip = -290;
      while (lip > -350 && !E.world.inFallsVoid(x, lip, 0)) lip -= 0.5;
      T.fresh(x, lip - 30);
      T.step(1 / 60);
      let best = 99;
      for (const c of E.cars.debug().cars) best = Math.min(best, Math.hypot(c.x - S.player.pos.x, c.z - S.player.pos.z));
      lands.push(best);
    }
    return { early, lands };
  });
  ok('you cannot see one before you have been over the falls', first.early === 0, first.early);
  ok('there is one in easy reach of where you land', Math.max(...first.lands) < 32, `${f1(Math.min(...first.lands))} to ${f1(Math.max(...first.lands))} m from it`);

  const laid = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const out = { starts: 0, cars: 0, buried: 0 };
    // The cars have to be there before the sweets are, or the sweets go inside.
    for (let x = -66; x <= 66; x += 12) {
      T.fresh(x, -345 - (x & 3) * 9);
      T.step(1 / 60);
      out.starts++; out.cars += E.cars.debug().cars.length; out.buried += T.buried();
    }
    // And over the waterfall itself, which sets you down in a street.
    T.fresh(8, 0);
    T.step(1 / 60);
    let lip = -250;
    while (lip > -350 && !E.world.inFallsVoid(8, lip, 0)) lip -= 0.5;
    P.pos.set(8, 0, lip + 3); T.step(1 / 60);
    P.pos.set(8, 0, lip - 0.5); T.step(1 / 60);
    out.fell = S.phase === 'falling';
    for (let i = 0; i < 1500 && S.phase === 'falling'; i++) T.step(1 / 30);
    // You come round on a beach. Walk up it to the first street with cars in it.
    out.on = S.phase; out.sand = P.pos.z;
    for (let i = 0; i < 400 && !E.cars.debug().cars.length && S.phase === 'playing'; i++) { P.pos.z -= 0.5; S.monster.pos.set(P.pos.x, S.monster.pos.y, P.pos.z + 45); T.step(1 / 30); }
    out.landed = E.cars.debug().cars.length; out.under = T.buried();
    // He is standing in a space when its car is put out.
    T.fresh(6, -752);
    const c = E.cars.pool.find((q) => q.key && q.mode === 'parked');
    const [key, x, z] = [c.key, c.x, c.z];
    S.spawn.x = 6; S.spawn.z = -752; E.startRun(); S.spawn.x = S.spawn.z = 0;
    S.monster.pos.set(x, S.monster.pos.y, z);
    E.cars.reset(); E.cars.scan();
    const again = E.cars.pool.find((q) => q.key === key);
    out.ghost = [again.solid];
    T.run(1);
    out.ghost.push(again.solid);
    return out;
  });
  ok('no sweet is ever inside one when a run begins', laid.buried === 0 && laid.cars > 40, `${laid.buried} in ${laid.cars} cars, ${laid.starts} starts`);
  ok('nor when you come down from the falls', laid.fell && laid.on === 'playing' && laid.landed > 0 && laid.under === 0, `${laid.landed} cars in the street behind the beach (z ${laid.sand.toFixed(0)}), ${laid.under} sweets in them`);
  ok('one put out where he is standing is solid once he has gone', !laid.ghost[0] && laid.ghost[1], laid.ghost.join(', then '));
}

// ------------------------------------------------------------ getting in and out
if (part('getting in and getting out')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T;
    const out = { in: 0, dist: [], out: [], inside: 0, wall: 0, far: [], back: 0, jumps: 0, held: 0, tips: 0, labels: [], gauge: [] };
    const label = () => document.querySelector('[aria-label="Jump"],[aria-label="Get out of the car"]');
    const tip = () => document.querySelector('.emhud-cartip').classList.contains('emhud-on');
    out.labels.push(label() && label().textContent);
    for (let i = 0; i < 8; i++) {
      T.fresh(6, -752);
      const c = E.cars.pool.find((q) => q.key && Math.abs(q.x - 6) < 24 && q.z > -760 && q.z < -735);
      const a = (i / 8) * Math.PI * 2;
      S.player.pos.set(c.x + Math.sin(a) * 4.5, 0, c.z + Math.cos(a) * 4.5);
      // Walk at it with the stick, from every side.
      const t = T.run(1.6, 1 / 60, () => { T.stick(Math.atan2(-(c.x - S.player.pos.x), -(c.z - S.player.pos.z))); return !S.player.car; });
      if (S.player.car) out.in++;
      if (i === 0) { T.step(1 / 60); out.tips += tip() ? 1 : 0; out.labels.push(label() && label().textContent, label() && label().getAttribute('aria-label')); }
      out.dist.push(t);
      T.stick(null);
      T.run(0.7);
      // Hold JUMP down hard, the way a thumb does.
      S.input.jumpPressed = true; S.input.jump = true;
      T.step(1 / 60);
      const p = S.player.pos;
      out.out.push(S.player.car ? 'still in' : Math.hypot(p.x - c.x, p.z - c.z));
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw), dx = p.x - c.x, dz = p.z - c.z;
      if (Math.abs(-dx * s - dz * k) < 2.145 && Math.abs(dx * k - dz * s) < 0.86) out.inside++;
      const hit = [];
      T.real.box({ x: p.x - 0.4, y: 0.36, z: p.z - 0.4 }, { x: p.x + 0.4, y: 1.4, z: p.z + 0.4 }, hit);
      if (hit.length) out.wall++;
      out.gauge.push(c.gauge);
      let up = 0;
      T.run(0.5, 1 / 60, () => { up = Math.max(up, S.player.pos.y); });
      if (up > 0.1) out.held++;
      out.jumps += T.count('jump');
      S.input.jump = false;
      out.far.push(S.player.car);
      // Standing where you were put down you stay on foot. Walk off and back.
      T.run(0.6);
      if (S.player.car) out.back = -99;
      const away = Math.atan2(-(p.x - c.x), -(p.z - c.z));
      const keep = c.gauge;
      T.run(0.8, 1 / 60, () => { T.stick(away); });
      T.run(1.6, 1 / 60, () => { T.stick(Math.atan2(-(c.x - p.x), -(c.z - p.z))); return !S.player.car; });
      if (S.player.car && Math.abs(S.player.fuel - keep) < 0.01) out.back++;
      T.stick(null);
    }
    T.run(0.05);
    out.tips += tip() ? 10 : 0;
    // In and out over the door, as it is SEEN: a vault, not a cut.
    {
      T.fresh(6, -752);
      const c = E.cars.pool.find((q) => q.key && Math.abs(q.x - 6) < 24 && q.z > -760 && q.z < -735);
      const g = E.player.object3D, last = g.position.clone();
      S.player.pos.set(c.x - Math.cos(c.yaw) * 2.2, 0, c.z + Math.sin(c.yaw) * 2.2);
      T.step(1 / 60); last.copy(g.position);
      out.hop = 0; out.grow = 0;
      let size = g.scale.x;
      const watch = () => { out.hop = Math.max(out.hop, g.position.distanceTo(last)); last.copy(g.position); out.grow = Math.max(out.grow, Math.abs(g.scale.x - size)); size = g.scale.x; };
      T.run(1.5, 1 / 60, () => { watch(); T.stick(Math.atan2(-(c.x - S.player.pos.x), -(c.z - S.player.pos.z))); return !S.player.car; });
      T.stick(null);
      T.run(0.8, 1 / 60, watch);
      out.seated = S.player.car;
      S.input.jumpPressed = true;
      T.run(0.6, 1 / 60, watch);
      out.afoot = !S.player.car;
    }
    T.fresh(6, -752);
    out.labels.push(label() && label().textContent);
    return out;
  });
  ok('walk into one from any side and you are in it', r.in === 8, `${r.in} of 8`);
  ok('the first time it says what a car is and is not', r.tips === 1, r.tips);
  ok('the JUMP button says GET OUT while you drive', r.labels[0] === 'JUMP' && r.labels[1] === 'GET OUT' && r.labels[2] === 'Get out of the car' && r.labels[3] === 'JUMP', r.labels.join(' / '));
  ok('pressing it puts you down beside the car', r.out.every((d) => typeof d === 'number' && d < 3.2), r.out.map(f1).join(', ') + ' m from its middle');
  ok('never in the car and never in a wall', r.inside === 0 && r.wall === 0, `${r.inside} and ${r.wall}`);
  ok('you are seen to get in and out, not to vanish', r.seated && r.afoot && r.hop < 0.45 && r.grow < 0.05, `${f2(r.hop)} m in the worst sixtieth of a second`);
  ok('and it is not a jump, even with the button held', r.jumps === 0 && r.held === 0, `${r.jumps} jumps, ${r.held} hops`);
  ok('it does not swallow you again where you stand', r.far.every((v) => !v) && r.back > 0);
  ok('walk off and back and it takes you, with what was left in it', r.back === 8, `${r.back} of 8`);

  const tight = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T;
    // Down an alley a hand wide, walls on both sides and one across the front.
    const out = [];
    for (const [name, boxes] of [
      ['wall on the left', [[3, 4.9, -780, -750]]],
      ['walls both sides', [[3, 5.0, -780, -750], [7.0, 9, -780, -750]]],
      ['walls all round but behind', [[3, 5.0, -780, -750], [7.0, 9, -780, -750], [3, 9, -768.5, -767.4]]],
    ]) {
      const c = T.drive(6, -765, 0, boxes);
      T.sim(0.6);
      S.input.jumpPressed = true;
      T.sim(0.02);
      const p = S.player.pos;
      const inWall = boxes.some((b) => p.x > b[0] - 0.44 && p.x < b[1] + 0.44 && p.z > b[2] - 0.44 && p.z < b[3] + 0.44);
      const inCar = Math.abs(p.x - c.x) < 0.86 + 0.4 && Math.abs(p.z - c.z) < 2.145 + 0.4;
      out.push({ name, ok: !S.player.car && !inWall && !inCar, x: +(p.x - c.x).toFixed(1), z: +(p.z - c.z).toFixed(1) });
    }
    return out;
  });
  ok('hemmed in, it still finds somewhere to put you', tight.every((t) => t.ok), tight.map((t) => `${t.name}: ${t.x}, ${t.z}`).join('; '));
}

// ------------------------------------------------------------------ driving
if (part('how it drives')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const out = {};
    T.drive(0, -765, -Math.PI / 2);
    let c = E.cars.pool.find((q) => q.mode === 'driven');
    T.sim(6, () => { T.stick(-Math.PI / 2); });                 // along the band, to stay on the street
    out.top = P.carSpeed;
    T.drive(0, -765, -Math.PI / 2);
    c = E.cars.pool.find((q) => q.mode === 'driven');
    let t6 = 0, t11 = 0;
    T.sim(6, (t) => { T.stick(-Math.PI / 2); if (!t6 && c.v > 7.2) t6 = t; if (!t11 && c.v > 11.7) t11 = t; });
    out.t6 = t6; out.t11 = t11;
    let x0 = c.x, v0 = c.v;
    let t = T.sim(5, () => { T.stick(Math.PI / 2); return c.v > 0.05; });
    out.stop = Math.abs(c.x - x0); out.stopT = t; out.v0 = v0;
    T.sim(2.5, () => { T.stick(Math.PI / 2); });
    out.rev = c.v;
    // Letting go: it rolls.
    T.drive(0, -765, -Math.PI / 2);
    c = E.cars.pool.find((q) => q.mode === 'driven');
    T.sim(4, () => { T.stick(-Math.PI / 2); });
    x0 = c.x; T.stick(null);
    out.rollT = T.sim(10, () => c.v > 0.05); out.roll = Math.abs(c.x - x0);
    // Round and round at full lock: how wide, how fast, how far it slides.
    T.drive(0, -765, 0);
    c = E.cars.pool.find((q) => q.mode === 'driven');
    let minX = 1e9, maxX = -1e9, slide = 0, n = 0, vs = 0, spin = 0;
    T.sim(12, (tt) => {
      T.stick(c.yaw + 1.2);
      if (tt > 5) { minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); slide = Math.max(slide, Math.abs(c.s)); vs += c.v; n++; spin = Math.max(spin, Math.abs(c.omega)); }
    });
    out.circle = maxX - minX; out.circleV = vs / n; out.slide = slide; out.spin = spin;
    // From a standstill every way across the screen, the way the stick points.
    out.eight = [];
    for (let i = 0; i < 8; i++) {
      const a = T.wrap((i / 8) * Math.PI * 2);
      T.drive(0, -765, 0);
      c = E.cars.pool.find((q) => q.mode === 'driven');
      // Straight back is the brake and then reverse, and there the tail leads.
      const back = Math.abs(a) > 2.2;
      T.sim(2.2, () => { T.stick(a); });
      const px = P.pos.x, pz = P.pos.z;
      T.sim(0.4, () => { T.stick(a); });
      const way = Math.atan2(-(P.pos.x - px), -(P.pos.z - pz));
      out.eight.push({ a: Math.round((a * 180) / Math.PI), off: Math.abs(T.wrap(way - a)) * 180 / Math.PI, back, v: c.v });
    }
    // Sharp left at speed: it runs wide of where it is pointed.
    T.drive(0, -765, -Math.PI / 2);
    c = E.cars.pool.find((q) => q.mode === 'driven');
    T.sim(4, () => { T.stick(-Math.PI / 2); });
    let wide = 0;
    T.sim(0.6, () => { T.stick(0); wide = Math.max(wide, Math.abs(T.wrap(Math.atan2(-P.vel.x, -P.vel.z) - c.yaw))); });
    out.wide = (wide * 180) / Math.PI;
    out.on = P.car;
    return out;
  });
  ok('flat out it does about 13 m/s', r.top > 12.6 && r.top < 13.3, `${f2(r.top)} m/s, against 7.2 on foot`);
  ok('it takes a moment to get going', r.t6 > 0.8 && r.t6 < 1.6 && r.t11 > 1.8 && r.t11 < 4, `${f2(r.t6)} s to running pace, ${f2(r.t11)} s to 90%`);
  ok('it cannot stop dead', r.stop > 4 && r.stop < 8, `${f1(r.stop)} m and ${f2(r.stopT)} s from ${f1(r.v0)} m/s`);
  ok('the stick held back becomes reverse', r.rev < -3.5 && r.rev > -4.6, `${f1(r.rev)} m/s`);
  ok('let go and it rolls on', r.rollT > 2.5 && r.roll > 15, `${f1(r.roll)} m`);
  ok('it has a turning circle', r.circle > 7.5 && r.circle < 16, `${f1(r.circle)} m across, at ${f1(r.circleV)} m/s`);
  ok('and slides a little in it', r.slide > 0.4 && r.slide < 2.5 && r.wide > 4 && r.wide < 20, `${f2(r.slide)} m/s sideways; ${f1(r.wide)} degrees in a sharp turn`);
  ok('it goes the way the stick points, all eight ways', r.eight.every((e) => e.off < 6), r.eight.map((e) => `${e.a}:${e.off.toFixed(0)}`).join(' ') + ' degrees off');
  ok('only straight back is done in reverse', r.eight.filter((e) => e.v < 0).length === r.eight.filter((e) => e.back).length, r.eight.filter((e) => e.v < 0).map((e) => e.a).join(', '));
}

// ----------------------------------------------------------- hitting things
if (part('hitting things')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const out = {};
    const at = (speed, yaw, boxes, sec, stick = yaw, x = 0, z = -765) => {
      const c = T.drive(x, z, yaw, boxes);
      T.sim(0.05);
      c.v = speed; P.fuel = 1;
      let deep = 0, back = 0, first = null;
      T.sim(sec, (t) => {
        T.stick(stick);
        for (const b of boxes) {
          if ((b[4] || 3) <= 0.35) continue;
          const dx = Math.max(b[0] - c.x, c.x - b[1], 0), dz = Math.max(b[2] - c.z, c.z - b[3], 0);
          deep = Math.max(deep, 0.80 - Math.hypot(dx, dz));
        }
        back = Math.min(back, c.v);
        if (first === null && T.count('crash')) first = { t, v: c.v, fuel: P.fuel };
      });
      return { v: c.v, fuel: P.fuel, crashes: T.count('crash'), dent: c.dent.slice(), deep, back, first, x: c.x, z: c.z, yaw: c.yaw, c };
    };
    const wall = [[-30, 30, -776, -775]];
    const clean = (o) => ({ ...o, c: undefined });
    out.square = clean(at(12.5, 0, wall, 1.2));
    out.slow = clean(at(4.2, 0, [[-30, 30, -769, -768]], 0.7, null));
    // The stick held on into a wall for six seconds is one crash and then a push.
    out.lean = clean(at(12.5, 0, wall, 6));
    // Along a wall at ten degrees to it.
    out.glance = clean(at(12, 0.17, [[-4, -2.2, -800, -760]], 1.0, 0.17));
    out.low = clean(at(12, 0, [[-3, 3, -772, -771, 0.3]], 1.0));
    out.step = clean(at(12, 0, [[-3, 3, -772, -771, 0.6]], 1.0));
    // A lamp post a hand across, dead centre and off one corner.
    out.post = clean(at(12, 0, [[-0.1, 0.1, -773.1, -772.9]], 1.0));
    out.corner = clean(at(12, 0, [[0.60, 0.80, -773.1, -772.9]], 1.0));
    // Another car.
    {
      const c = T.drive(0, -765, 0, []);
      T.sim(0.05);
      const other = E.cars.pool.find((q) => q.key && q !== c);
      E.cars.place(E.cars.pool.indexOf(other), 0.2, -775, 0.3);
      c.v = 12; T.sim(1, () => { T.stick(0); });
      out.car = { crashes: T.count('crash'), gap: Math.hypot(c.x - other.x, c.z - other.z) };
    }
    // Three real hits and it is scrap.
    {
      const c = T.drive(0, -765, 0, wall);
      let hits = 0;
      const t = T.sim(24, () => {
        // Hit it, back off, hit it again, as fast as it will go.
        const gap = c.z + 775;
        if (c.back0 === undefined) c.back0 = false;
        if (T.count('crash') > hits) { hits = T.count('crash'); c.back0 = true; }
        if (c.back0 && gap > 9) c.back0 = false;
        T.stick(c.back0 ? Math.PI : 0);
        return P.car === 1;
      });
      out.three = { hits: T.count('crash'), t, car: P.car, fuel: c.gauge, alive: S.phase };
      delete c.back0;
      // And it will not have you back.
      T.sim(0.5, () => { T.stick(null); });
      P.pos.set(c.x + 3, 0, c.z + 3); T.sim(0.3);
      P.pos.set(c.x + 1.0, 0, c.z); T.sim(0.3);
      out.three.again = P.car;
    }
    // Dead ends: nose in a corner, flank to a wall. The stick alone gets out.
    out.wedge = [];
    for (const [name, x, z, yaw, boxes] of [
      ['corner', 0, -765, 0.6, [[-6, 6, -768.4, -767], [-3.2, -2, -768, -755]]],
      ['alley', 0, -765, 0, [[-6, -1.0, -775, -758], [1.0, 6, -775, -758], [-6, 6, -769, -767.2]]],
      ['post between the wheels', 0, -765, 0, [[-0.1, 0.1, -767.4, -767.2], [-1.4, -1.2, -766, -765.8], [1.2, 1.4, -766, -765.8]]],
    ]) {
      const c = T.drive(x, z, yaw, boxes);
      T.sim(1.0, () => { T.stick(yaw); });
      P.fuel = 1;
      T.sim(4, () => { T.stick(Math.PI); });
      out.wedge.push({ name, out: Math.hypot(c.x - x, c.z - z), car: P.car });
    }
    // Nose to a wall, and then the stick along it, or slantwise into it: nobody
    // thinks to pull back first with him ten metres behind.
    out.along = [];
    for (const [name, way, v] of [['left', Math.PI / 2, 12], ['right', -Math.PI / 2, 12], ['slantwise', -Math.PI / 4, 12], ['from a touch', -Math.PI / 2, 2]]) {
      const c = T.drive(0, -765, 0, wall);
      T.sim(0.05); c.v = v;
      T.sim(4, () => { T.stick(0); return !(c.z < -770 && Math.abs(c.v) < 0.3); });
      const t = T.sim(8, () => { T.stick(way); return Math.abs(c.v) < 5; });
      out.along.push({ name, t, car: P.car, off: Math.abs(T.wrap(c.yaw - Math.sign(way) * Math.PI / 2)) });
    }
    return out;
  });
  ok('square into a wall is a crash', r.square.crashes === 1 && r.square.first && Math.abs(r.square.first.v) < 3, r.square.first && `stopped dead ${f2(r.square.first.t)} s on`);
  ok('it bounces back a little', r.square.back < -0.5 && r.square.back > -3, `${f1(r.square.back)} m/s`);
  ok('it costs a third of the gauge', Math.abs(1 - r.square.first.fuel - 1 / 3) < 0.03, `${f2(1 - r.square.first.fuel)} gone`);
  ok('and leaves a dent you can see, at the front', r.square.dent[0] >= 0.45 && r.square.dent[1] === 0, r.square.dent.map(f1).join(' '));
  ok('at a crawl it only touches', r.slow.crashes === 0, `${r.slow.crashes} crashes from 4 m/s`);
  ok('holding on into the wall is not another crash', r.lean.crashes === 1, `${r.lean.crashes} in six seconds`);
  ok('a glancing touch scrapes along and costs speed', r.glance.crashes === 0 && r.glance.v > 4 && r.glance.v < 11.5, `12.0 to ${f1(r.glance.v)} m/s`);
  ok('it never goes into what it hits', Math.max(r.square.deep, r.slow.deep, r.glance.deep, r.post.deep) < 0.12, `${f2(Math.max(r.square.deep, r.slow.deep, r.glance.deep, r.post.deep))} m at worst`);
  ok('a thing you could step over is driven over', r.low.crashes === 0 && r.low.v > 9 && r.low.z < -774, `${f1(r.low.v)} m/s after it`);
  ok('knee high is not', r.step.crashes === 1, r.step.crashes);
  ok('a lamp post counts, in the middle or on the corner', r.post.crashes === 1 && r.corner.crashes + (r.corner.v < 11 ? 1 : 0) >= 1, `${r.post.crashes}; corner ${r.corner.crashes}, ${f1(r.corner.v)} m/s`);
  ok('so does another car', r.car.crashes === 1 && r.car.gap > 2.2, `${f1(r.car.gap)} m between their middles`);
  ok('three of them finish it, and you are on foot', r.three.hits === 3 && !r.three.car && r.three.fuel === 0 && r.three.alive === 'playing', `${r.three.hits} hits in ${f1(r.three.t)} s`);
  ok('and it is scrap: it will not have you back', !r.three.again);
  ok('with its nose to a wall it turns away by itself', r.along.every((w) => w.car && w.t < 4 && w.off < 0.8), r.along.map((w) => `${w.name}: ${f1(w.t)} s`).join(', '));
  ok('it cannot be wedged', r.wedge.every((w) => w.car && w.out > 3), r.wedge.map((w) => `${w.name}: ${f1(w.out)} m clear`).join(', '));
}

// ------------------------------------------------------------ fuel and ground
if (part('fuel, ground and hazards')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const out = {};
    let c = T.drive(0, -765, -Math.PI / 2);
    P.fuel = 1;
    T.sim(5, () => { T.stick(-Math.PI / 2); });
    out.drain = (1 - P.fuel) / 5;
    T.drive(0, -765, 0); P.fuel = 1;
    c = E.cars.pool.find((q) => q.mode === 'driven');
    let emptyAt = 0;
    out.life = T.sim(60, (t) => { T.stick(t * 0.35); if (!emptyAt && P.fuel <= 0) emptyAt = t; return P.car === 1; });
    out.emptyAt = emptyAt; out.after = { car: P.car, mode: c.mode, phase: S.phase };
    // Off the street: the beach end of the band, where the city has run out.
    c = T.drive(0, -640, -Math.PI / 2);
    T.sim(4, () => { T.stick(-Math.PI / 2); });
    out.soft = P.car ? P.carSpeed : -1;
    // Mud and sinking sand, through the whole frame, since hazards.js says so.
    out.ground = {};
    for (const kind of ['mud', 'quicksand']) {
      T.drive(0, -765, -Math.PI / 2);
      c = E.cars.pool.find((q) => q.mode === 'driven');
      E.hazards.place(kind, 0, -765, 7);
      T.run(1.6, 1 / 60, () => { T.stick(-Math.PI / 2); });
      out.ground[kind] = { v: P.carSpeed, mul: S.hazards.playerMul };
      T.run(6, 1 / 60, () => { T.stick(-Math.PI / 2); return Math.abs(P.pos.x) < 9; });
      out.ground[kind].out = Math.abs(P.pos.x) >= 9 || P.carSpeed > 6;
    }
    // A vent under it, and a rock on top of it.
    T.drive(0, -765, 0);
    E.hazards.place('vents', 0, -765, 1.2);
    let up = 0;
    const v = E.cars.pool.find((q) => q.mode === 'driven');
    let shook = 0;
    T.run(9, 1 / 60, () => { T.stick(null); up = Math.max(up, P.pos.y); shook = Math.max(shook, v.bump); });
    out.vent = { up, shook, car: P.car, jumps: T.count('jump') };
    T.drive(0, -765, 0); P.fuel = 1;
    E.hazards.place('rocks', P.pos.x, P.pos.z);
    T.run(4, 1 / 60, () => !T.count('crash'));
    out.rock = { crashes: T.count('crash'), fuel: P.fuel, car: P.car };
    return out;
  });
  ok('the gauge runs down as you drive', r.drain > 0.025 && r.drain < 0.035, `${(r.drain * 100).toFixed(1)}% a second`);
  ok('so nobody drives for ever', r.emptyAt > 28 && r.emptyAt < 38 && r.after.car === 0 && r.after.phase === 'playing', `empty after ${f1(r.emptyAt)} s, out of it after ${f1(r.life)} s`);
  ok('soft ground outside the city slows it', r.soft > 3 && r.soft < 7.2, `${f1(r.soft)} m/s flat out on a beach`);
  ok('mud slows it', r.ground.mud.v < 9 && r.ground.mud.out, `${f1(r.ground.mud.v)} m/s in it`);
  ok('so does sinking sand, and neither can hold it', r.ground.quicksand.v < 7 && r.ground.quicksand.out, `${f1(r.ground.quicksand.v)} m/s in it`);
  ok('steam rocks it and does not throw it', r.vent.shook > 0.5 && r.vent.up < 0.2 && r.vent.car === 1 && r.vent.jumps === 0, `shaken ${f1(r.vent.shook)}, lifted ${f2(r.vent.up)} m`);
  ok('a rock that lands on it is a crash', r.rock.crashes === 1 && r.rock.fuel < 0.68, `${f2(r.rock.fuel)} left`);

  const w = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player, W = E.world;
    // The lake in front of the falls, from the bank; and the drop behind them,
    // from the city. Each at ten metres a second, from a dozen places.
    const water = T.real.water, gone = E.world.inFallsVoid;
    const out = { lake: 0, lakeIn: 0, drop: 0, dropIn: 0, back: 0 };
    for (let i = 0; i < 24; i++) {
      const lake = i % 2 === 0;
      const x = -66 + i * 6;
      const bad = lake ? (q, r2) => water(q, r2) > 0 : (q, r2) => gone(q, r2, 0);
      let z = lake ? -215 : -345;
      while (lake ? !bad(x, z) && z > -275 : !bad(x, z) && z < -300) z += lake ? -0.5 : 0.5;
      if (!bad(x, z)) continue;
      const yaw = (lake ? 0 : Math.PI) + ((i % 5) - 2) * 0.25;
      const c = T.drive(x + Math.sin(yaw) * 9, z + Math.cos(yaw) * 9, yaw);
      W.waterAt = water;
      T.sim(0.02); c.v = 10; P.fuel = 1;
      let wet = 0;
      T.sim(2.5, () => { T.stick(yaw); P.fuel = 1; if (bad(c.x, c.z)) wet = 1; });
      if (lake) { out.lake++; out.lakeIn += wet; } else { out.drop++; out.dropIn += wet; }
      const x1 = c.x, z1 = c.z;
      T.sim(3, () => { T.stick(yaw + Math.PI); P.fuel = 1; });
      if (Math.hypot(c.x - x1, c.z - z1) > 3) out.back++;
    }
    return out;
  });
  ok('water is a wall', w.lake >= 8 && w.lakeIn === 0, `${w.lake} tries at full tilt, ${w.lakeIn} got in`);
  ok('so is the drop behind the falls', w.drop >= 8 && w.dropIn === 0, `${w.drop} tries, ${w.dropIn} went over`);
  ok('and you can always back away', w.back === w.lake + w.drop, `${w.back} of ${w.lake + w.drop}`);
}

// ------------------------------------------------------------------- people
if (part('people in the road')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const out = { runs: 0, closest: 99, stopped: 0, back: 0, side: 99 };
    let people = [];
    const near = (x, z, r2) => people.some((q) => Math.hypot(q.x - x, q.z - z) < r2);
    /** Metres from a person to the bodywork. */
    const gap = (c, q) => {
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw), dx = q.x - c.x, dz = q.z - c.z;
      return Math.hypot(Math.max(0, Math.abs(-dx * s - dz * k) - 2.145), Math.max(0, Math.abs(dx * k - dz * s) - 0.86));
    };
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 60; i++) {
      // Somebody somewhere ahead, flat out at them, with the stick on them all
      // the way: straight, round a bend, and from a standstill right in front.
      const c = T.drive(0, -765, 0);
      E.ctx.friends.near = near;
      const kind = i % 3;
      const d = kind === 2 ? 3.2 + rnd() * 2 : 12 + rnd() * 14;
      const a = kind === 1 ? (rnd() - 0.5) * 2.4 : (rnd() - 0.5) * 0.3;
      people = [{ x: -Math.sin(a) * d, z: -765 - Math.cos(a) * d }];
      if (i % 5 === 0) people.push({ x: people[0].x + 0.7, z: people[0].z + 0.4 });
      T.sim(0.02);
      c.v = kind === 2 ? 0 : 12.9;
      let best = 99;
      T.sim(4, () => {
        T.stick(Math.atan2(-(people[0].x - c.x), -(people[0].z - c.z)));
        for (const q of people) best = Math.min(best, gap(c, q));
      });
      out.runs++;
      out.closest = Math.min(out.closest, best);
      if (Math.abs(c.v) < 0.3) out.stopped++;
      const x0 = c.x, z0 = c.z;
      T.sim(2.5, () => { T.stick(c.yaw + Math.PI); });
      if (Math.hypot(c.x - x0, c.z - z0) > 2) out.back++;
    }
    // In reverse, onto somebody standing behind it.
    {
      const c = T.drive(0, -765, 0);
      E.ctx.friends.near = near;
      people = [{ x: 0.3, z: -765 + 7 }];
      let best = 99;
      T.sim(4, () => { T.stick(Math.PI); best = Math.min(best, gap(c, people[0])); });
      out.reverse = best;
    }
    // Walking across in front of it at a stroll, and at a jog.
    out.cross = 99;
    for (const v of [1.3, 2.6]) for (let i = 0; i < 12; i++) {
      const c = T.drive(0, -765, 0);
      E.ctx.friends.near = near;
      const d = 9 + i * 1.5;
      people = [{ x: -v * (d / 12), z: -765 - d }];
      T.sim(0.02); c.v = 12;
      T.sim(3, () => { T.stick(0); people[0].x += v / 120; out.cross = Math.min(out.cross, gap(c, people[0])); });
    }
    // And with nobody near the road it does not brake for them.
    {
      const c = T.drive(0, -765, 0);
      E.ctx.friends.near = near;
      people = [{ x: 3.2, z: -775 }];
      T.sim(0.02); c.v = 12; T.sim(1, () => { T.stick(0); });
      out.pass = c.v;
    }
    // Nor does somebody standing beside it keep it from setting off.
    {
      const c = T.drive(0, -765, 0);
      E.ctx.friends.near = near;
      people = [{ x: 1.35, z: -765 - 1.6 }];
      T.sim(1.5, () => { T.stick(0); });
      out.off = c.v;
    }
    T.city();
    void P;
    return out;
  });
  ok('it stops short of anybody, whatever you do', r.closest > 0.15 && r.stopped === r.runs, `${r.runs} tries flat out at them, never nearer than ${f2(r.closest)} m, ${r.stopped} stopped`);
  ok('and can still back away', r.back === r.runs, `${r.back} of ${r.runs}`);
  ok('in reverse too', r.reverse > 0.1, `${f2(r.reverse)} m`);
  ok('nor does it touch anybody who walks across', r.cross > 0.05, `${f2(r.cross)} m at the nearest`);
  ok('it drives past somebody on the pavement', r.pass > 11, `${f1(r.pass)} m/s`);
  ok('and sets off with somebody standing beside it', r.off > 5, `${f1(r.off)} m/s after a second and a half`);
}

// --------------------------------------------------------- the real walkers
if (part('the three of them and a car that stands')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, kinds = ['grownup', 'redhead', 'kid'];
    const L = E.CONFIG.world.car.length / 2, W = E.CONFIG.world.car.width / 2;
    /** Metres from them to the bodywork, less than nothing inside it. */
    const gap = (c, m) => { const s = Math.sin(c.yaw), k = Math.cos(c.yaw), dx = m.x - c.x, dz = m.z - c.z; return Math.max(Math.abs(-dx * s - dz * k) - L, Math.abs(dx * k - dz * s) - W); };
    const who = () => { const f = E.friends.info().folk; return kinds.map((n) => f.find((q) => q.kind === n || q.who === n || q.name === n) || f[kinds.indexOf(n)]); };
    const out = { tries: 0, left: 0, worst: 9, slow: 0, inside: 0, looks: 0 };
    for (let i = 0; i < 12; i++) {
      const c = T.drive(0, -765, i * 0.55);
      T.city();
      T.step(1 / 30);      // they are not in the world before its first frame
      // Dropped onto the bonnet, the boot, a door: wherever they are, they get off it.
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw), at = (ahead, side) => ({ x: c.x - s * ahead + k * side, z: c.z - k * ahead - s * side, stay: 9 });
      E.friends.put({ grownup: at(1.5, 0.3), redhead: at(-1.6, -0.4), kid: at(0.2, i & 1 ? 0.6 : -0.6) });
      let clear = -1;
      for (let n = 0; n < 75; n++) { T.away(); T.stick(null); T.step(1 / 30); if (clear < 0 && who().every((m) => gap(c, m) > 0)) clear = n / 30; }
      out.tries++;
      if (clear >= 0) out.left++;
      out.slow = Math.max(out.slow, clear < 0 ? 99 : clear);
      for (const m of who()) out.worst = Math.min(out.worst, gap(c, m));
      // And they go about their business round it without strolling through it.
      E.friends.put({ grownup: at(5, 1), redhead: at(-5, -1), kid: at(1, 4) });
      for (let n = 0; n < 240; n++) { T.away(); T.stick(null); T.step(1 / 30); if (n > 20) { out.looks++; if (who().some((m) => gap(c, m) < -0.1)) out.inside++; } }
    }
    T.city();
    return out;
  });
  ok('whoever finds themselves in a car that stands still gets off it', r.left === r.tries && r.worst > -0.05, `${r.left} of ${r.tries}, in ${f1(r.slow)} s at most, ${f2(r.worst)} m clear at the end`);
  ok('and nobody strolls into the end of one', r.inside < r.looks * 0.01, `${r.inside} of ${r.looks} looks`);
}

// -------------------------------------------------------------- picking up
if (part('what you pick up')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const out = {};
    T.drive(0, -765, -Math.PI / 2);
    S.power.magnetT = 0;
    P.fuel = 1;
    // Eight seconds of steering for the nearest one ahead, as anybody would.
    const c = E.cars.pool.find((q) => q.mode === 'driven');
    T.run(8, 1 / 60, () => {
      P.fuel = 1;
      let best = 1e9, way = c.yaw;
      for (const e of T.sweets()) {
        const dx = e.x - c.x, dz = e.z - c.z, d = Math.hypot(dx, dz), a = Math.atan2(-dx, -dz), off = Math.abs(T.wrap(a - c.yaw));
        if (d < 40 && d + off * 14 < best && Math.abs(e.z + 765) < 25) { best = d + off * 14; way = a; }
      }
      T.stick(way);
    });
    out.sweets = T.count('collect');
    T.drive(0, -765, -Math.PI / 2);
    const q = E.pickups.spawnPower('shield', 12, -765.6);
    T.run(4, 1 / 60, () => { T.stick(-Math.PI / 2); return !T.count('powerup'); });
    out.power = !!q && T.count('powerup') > 0;
    out.quest = [];
    for (const kind of ['key', 'lantern']) {
      T.drive(0, -765, -Math.PI / 2);
      E.pickups.clearQuest();
      E.pickups.placeQuest({ kind, x: 12, z: -765.5 });
      T.run(4, 1 / 60, () => { T.stick(-Math.PI / 2); return !T.count('quest'); });
      out.quest.push(`${kind} ${T.count('quest')}`);
    }
    E.pickups.clearQuest();
    // A gate that is shut is as solid as anything; its pillars always are.
    out.gate = [];
    for (const [name, dx] of [['pillar', 2.2], ['leaves', 0]]) {
      const c = T.drive(0, -765, 0);
      E.pickups.clearQuest();
      const g = E.pickups.placeQuest({ kind: 'gate', x: dx, z: -779, locked: true });
      T.sim(0.02); c.v = 9;
      T.sim(1.6, () => { T.stick(0); });
      out.gate.push({ name, made: !!g, crashes: T.count('crash'), z: c.z });
      E.pickups.clearQuest();
    }
    return out;
  });
  ok('sweets are taken by driving over them', r.sweets >= 3, `${r.sweets} in eight seconds of steering for them`);
  ok('so are power-ups', r.power);
  ok('and keys and lanterns', r.quest.join() === 'key 1,lantern 1', r.quest.join(', '));
  ok('a gate in the road is an obstacle', r.gate.every((g) => g.made && g.crashes === 1 && g.z > -779.2), r.gate.map((g) => `${g.name}: ${g.crashes}`).join(', '));
}

// ----------------------------------------------------------- the Protector
if (part('the Protector')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player, C = E.CONFIG.world.car;
    const levels = E.CONFIG.levels;
    const lead = (R) => (p) => p.yaw + 0.42 * Math.min(1, 1 / R / Math.min(C.turnRate / Math.max(1, p.carSpeed), 1 / C.turnRadius));
    // Keeps this far from him and goes round and round, watching him all the time.
    const orbit = (R) => (p, m) => {
      const dx = p.pos.x - m.x, dz = p.pos.z - m.z, d = Math.hypot(dx, dz) || 1;
      const k = Math.max(-1, Math.min(1, (R - d) / 6)) * 1.4;
      return Math.atan2(-(-dz / d + (dx / d) * k), -(dx / d + (dz / d) * k));
    };
    const ways = {
      'full lock': (p) => p.yaw + 1.2, '7 m circle': lead(7), '10 m circle': lead(10), '15 m circle': lead(15), '22 m circle': lead(22),
      'round him at 12 m': orbit(12), 'round him at 18 m': orbit(18), 'round him at 25 m': orbit(25), 'figures of eight': (p, m, t) => p.yaw + 0.3 * Math.sign(Math.sin(t * 0.9)),
      'straight away': () => -Math.PI / 2,
    };
    const play = (way, L, sec = 45) => {
      const c = T.drive(0, -765, way === ways['straight away'] ? -Math.PI / 2 : 0);
      S.level = { ...S.level, speed: L.speed, scale: L.scale };
      const m = S.monster;
      m.speed = L.speed; m.scale = L.scale;
      if (way === ways['straight away']) m.pos.set(-14, m.pos.y, -765); else m.pos.set(0, m.pos.y, -751);
      P.fuel = 1;
      let max = 0;
      const t = T.sim(sec, (tt, i) => {
        if (P.car && i % 12 === 0) T.stick(way(P, m.pos, tt));
        max = Math.max(max, Math.hypot(P.pos.x - m.pos.x, P.pos.z - m.pos.z));
        return P.car === 1;
      }, true);
      void c;
      return { t, caught: S.phase === 'dead', max, gap: Math.hypot(P.pos.x - m.pos.x, P.pos.z - m.pos.z), car: P.car };
    };
    const out = { rows: {}, crash: [] };
    for (const k in ways) out.rows[k] = levels.map((L) => play(ways[k], L));
    // Leaving him, in a line and swinging from side to side, is not teasing him. And
    // a car that stands far off is not run down at the pace of one that drives.
    out.leave = [];
    for (const L of levels) for (const swing of [0, 0.5]) {
      T.drive(0, -765, 0);
      S.level = { ...S.level, speed: L.speed, scale: L.scale };
      const m = S.monster; m.speed = L.speed; m.scale = L.scale; m.pos.set(0, m.pos.y, -751);
      P.fuel = 1;
      let over = 0;
      T.sim(16, (tt, i) => {
        if (i % 12 === 0) T.stick(swing * Math.sign(Math.sin(tt * 1.6)));
        if (Math.hypot(P.pos.x - m.pos.x, P.pos.z - m.pos.z) < 32) over = Math.max(over, m.speed - L.speed);
        return P.car === 1;
      }, true);
      out.leave.push(over);
    }
    out.stands = levels.map((L) => {
      const c = T.drive(0, -765, 0);
      S.level = { ...S.level, speed: L.speed, scale: L.scale };
      const m = S.monster; m.speed = L.speed; m.scale = L.scale; m.pos.set(0, m.pos.y, -720);
      let over = 0;
      T.sim(3, () => { c.v = 0; over = Math.max(over, m.speed - L.speed); return P.car === 1; }, true);
      return over;
    });
    // The price of a crash: how much ground he makes up while you sit there.
    for (const L of levels) {
      const c = T.drive(0, -765, -Math.PI / 2, [[20, 21, -790, -740]]);
      S.level = { ...S.level, speed: L.speed, scale: L.scale };
      const m = S.monster; m.speed = L.speed; m.scale = L.scale; m.pos.set(-16, m.pos.y, -765);
      P.fuel = 1;
      T.sim(6, () => { T.stick(-Math.PI / 2); return !T.count('crash'); }, true);
      const before = c.x - m.pos.x;
      T.sim(1.6, () => { T.stick(Math.PI / 2); return S.phase === 'playing'; }, true);
      out.crash.push({ before, after: Math.hypot(P.pos.x - m.pos.x, P.pos.z - m.pos.z) });
    }
    return out;
  });
  const speeds = await page.evaluate(() => window.__EMEEM__.CONFIG.levels.map((l) => l.speed));
  for (const k of Object.keys(r.rows)) {
    const row = r.rows[k];
    const text = row.map((v, i) => `${speeds[i]}:${v.caught ? '' : 'free '}${v.t.toFixed(0)}s`).join('  ');
    if (k === 'straight away') {
      ok('driving straight away from him works, for one tank', row.every((v) => !v.caught), text);
      ok('but he is never left behind for good', row.every((v) => v.max < 60), `${f1(Math.max(...row.map((v) => v.max)))} m at the most, ${f1(Math.min(...row.map((v) => v.gap)))} to ${f1(Math.max(...row.map((v) => v.gap)))} m when the tank is dry`);
    } else ok(`${k} is no hiding place, at any of his speeds`, row.every((v) => v.caught && v.t < 33), `${text}; ${row.map((v) => v.max.toFixed(0)).join(' ')} m at the most`);
  }
  ok('whoever drives away from him is not run down for it', r.leave.every((v) => v < 0.25), `at most ${f2(Math.max(...r.leave))} m/s over his own pace while he is near (${r.leave.map(f2).join(" ")})`);
  ok('nor is a car that stands', r.stands.every((v) => v < 0.25), `45 m off: at most ${f2(Math.max(...r.stands))} m/s over it`);
  ok('a crash lets him close in', r.crash.every((c) => c.after < c.before - 5), r.crash.map((c) => `${c.before.toFixed(0)} to ${c.after.toFixed(0)}`).join(', ') + ' m');

  const caught = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const c = T.drive(0, -765, 0);
    T.run(0.4);
    S.monster.pos.set(c.x + 2.4, S.monster.pos.y, c.z);
    for (let i = 0; i < 90 && S.phase === 'playing'; i++) T.step(1 / 60);
    const p = P.pos;
    const res = { phase: S.phase, car: P.car, fuel: P.fuel, inside: Math.abs(p.x - c.x) < 0.86 && Math.abs(p.z - c.z) < 2.145, d: Math.hypot(p.x - S.monster.pos.x, p.z - S.monster.pos.z) };
    for (let i = 0; i < 30; i++) T.step(1 / 30);
    res.seat = E.cars.seat.on; res.scale = E.player.object3D.scale.x;
    return res;
  });
  ok('he can take you out of the driving seat', caught.phase === 'dead' && !caught.car && !caught.inside && !caught.seat && caught.scale === 1, `${f1(caught.d)} m from him, on the ground`);
}

// ------------------------------------------------------------ leaving it clean
if (part('coming away clean')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const out = {};
    const clean = () => ({ car: P.car, fuel: P.fuel, v: P.carSpeed, pull: S.camera.pull, seat: E.cars.seat.on, driving: E.cars.driving(), scale: E.player.object3D.scale.x, label: document.querySelector('[aria-label="Jump"]') !== null });
    const good = (c) => !c.car && !c.fuel && !c.v && !c.seat && !c.driving && c.scale === 1 && c.label;
    const start = () => { T.drive(0, -765, 0); T.run(1.2, 1 / 60, () => { T.stick(0); }); return P.car === 1 && S.camera.pull > 0.2; };
    out.begun = start();
    S.spawn.z = -765; E.startRun(); S.spawn.z = 0; T.step(1 / 60);
    out.restart = clean(); out.restart.good = good(out.restart) && !out.restart.pull && E.world.extras.length === E.cars.debug().cars.filter((c) => c.solid).length * 3;
    start(); E.bus.emit('restart'); T.step(1 / 60);
    out.again = clean(); out.again.good = good(out.again);
    // Winning, and running out of time: it brakes to a stop with you in it, and
    // the next run begins on foot.
    const ends = (phase, reason) => {
      start(); S.phase = phase; E.campaign.reason = reason;
      const c = E.cars.pool.find((q) => q.mode === 'driven');
      let jolt = 0, v = c.v;
      const from = v;
      for (let i = 0; i < 150; i++) { T.step(1 / 60); jolt = Math.max(jolt, Math.abs(c.v - v)); v = c.v; }
      const still = { from, jolt, v: c.v, in: P.car === 1 && E.cars.seat.on };
      E.campaign.reason = '';
      S.spawn.z = -765; E.startRun(); S.spawn.z = 0; T.step(1 / 60);
      const o = { ...clean(), ...still };
      o.good = good({ ...o, v: 0 }) && from > 5 && jolt < 0.4 && o.v === 0 && o.in;
      return o;
    };
    out.won = ends('won', '');
    out.time = ends('dead', 'time');
    // Pausing: nothing moves, nothing is lost.
    start();
    const c = E.cars.pool.find((q) => q.mode === 'driven');
    const was = [c.x, c.z, c.v, P.fuel].join();
    E.pause.pause();
    out.paused = E.pause.held;
    for (let i = 0; i < 20; i++) T.step(1 / 30);
    out.pause = { same: was === [c.x, c.z, c.v, P.fuel].join() };
    // Another level, from the wheel. (A new run also ends the pause.)
    start(); E.campaign.start('city-1');
    T.step(1 / 60);
    out.level = clean(); out.level.good = good(out.level);
    E.campaign.leave();
    // The falls take you whatever you are in.
    start(); S.phase = 'falling'; T.step(1 / 60);
    out.falls = clean(); out.falls.good = !out.falls.car && !out.falls.driving && !out.falls.seat;
    T.fresh(0, -765); T.step(1 / 60);
    out.sunk = clean(); out.sunk.good = good(out.sunk);
    // Drawn up on a bank beside a canoe you are in the one and not in the other.
    T.drive(0, -765, 0); T.city();
    E.cars.place(-1, 0, -1385, 0); T.run(0.1);
    const canoe = E.boats.debug().boats[1];
    E.cars.place(-1, canoe.x, canoe.z + 1.7, Math.PI / 2); E.boats.update(1 / 60, E.ctx);
    out.canoe = { car: P.car, boat: P.boat, off: Math.hypot(P.pos.x - canoe.x, P.pos.z - canoe.z) };
    // The same car is not waiting in its space again, but a new run brings it back.
    T.drive(0, -765, 0);
    const key = E.cars.pool.find((q) => q.mode === 'driven').key;
    T.sim(1);
    E.cars.scan();
    out.twins = E.cars.pool.filter((q) => q.key === key).length;
    T.fresh(0, -765); E.cars.scan();
    out.backAgain = E.cars.pool.filter((q) => q.key === key).length;
    return out;
  });
  ok('a restart', r.begun && r.restart.good, JSON.stringify(r.restart.good ? '' : r.restart));
  ok('another go', r.again.good, JSON.stringify(r.again.good ? '' : r.again));
  ok('winning at the wheel: it pulls up, and the next run is on foot', r.won.good, r.won.good ? `from ${f1(r.won.from)} m/s` : JSON.stringify(r.won));
  ok('running out of time too', r.time.good, JSON.stringify(r.time.good ? '' : r.time));
  ok('pausing holds everything where it is', r.paused && r.pause.same, `held ${r.paused}`);
  ok('a change of level', r.level.good, JSON.stringify(r.level.good ? '' : r.level));
  ok('the falls', r.falls.good && r.sunk.good, JSON.stringify(r.falls.good ? '' : r.falls));
  ok('a canoe does not take you out of it', r.canoe.car === 1 && !r.canoe.boat && r.canoe.off < 2.2, `${f1(r.canoe.off)} m from one`);
  ok('there is only ever one of each car', r.twins === 1 && r.backAgain === 1, `${r.twins}, and ${r.backAgain} next time`);
}

// --------------------------------------------------------------- frame rate
if (part('at 30 and at 120 frames a second')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, P = S.player;
    const play = (dt) => {
      const c = T.drive(0, -765, 0, [[-30, -18, -790, -740]]);
      const n = Math.round(4 / dt), path = [];
      for (let i = 0; i < n; i++) {
        const t = i * dt;
        // The stick moves only on the thirtieths, so both are given the same.
        const k = Math.floor(t * 30 + 1e-6);
        T.away();
        T.stick(k < 40 ? 0 : k < 75 ? 1.2 : Math.PI / 2);
        T.step(dt);
        if (Math.abs((t + dt) * 2 - Math.round((t + dt) * 2)) < 1e-6) path.push([c.x, c.z, c.v]);
      }
      return { path, crashes: T.count('crash'), fuel: P.fuel };
    };
    const a = play(1 / 30), b = play(1 / 120);
    let off = 0;
    for (let i = 0; i < Math.min(a.path.length, b.path.length); i++) off = Math.max(off, Math.hypot(a.path[i][0] - b.path[i][0], a.path[i][1] - b.path[i][1]));
    // How evenly it goes down the road on the SCREEN, on displays that do not
    // keep step with the physics and with clocks that are never quite even.
    const even = (hz, wobble) => {
      const c = T.drive(0, -765, 0);
      let seed = 11;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
      T.sim(0.1); c.v = 13;
      T.run(0.5, 1 / hz, () => { c.v = 13; T.stick(0); P.fuel = 1; });
      const at = E.cars.seat.position, last = at.clone();
      let worst = 0;
      for (let i = 0; i < hz; i++) {
        const dt = 1 / hz + rnd() * wobble;
        T.stick(0); T.away(); P.fuel = 1;
        T.step(dt);
        worst = Math.max(worst, Math.abs(Math.hypot(at.x - last.x, at.z - last.z) - c.v * dt));
        last.copy(at);
      }
      return worst;
    };
    const jitter = [[30, 0.0006], [60, 0.0006], [90, 0], [120, 0.0004], [144, 0]].map(([hz, w]) => [hz, even(hz, w)]);
    void S;
    return { off, n: [a.path.length, b.path.length], crashes: [a.crashes, b.crashes], jitter };
  });
  ok('the same drive ends in the same place', r.off < 0.25 && r.crashes[0] === r.crashes[1], `${(r.off * 100).toFixed(1)} cm apart at worst over 4 s, ${r.crashes.join(' and ')} crashes`);
  ok('and it never shivers against the road, whatever the screen', r.jitter.every((j) => j[1] < 0.02), r.jitter.map(([hz, w]) => `${hz} Hz: ${(w * 100).toFixed(1)} cm`).join(', '));
}

// ------------------------------------------------------------ what it looks like
if (part('the body and its lamps')) {
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, T = window.__T, kids = E.cars.group.children;
    const of = (name) => kids.find((m) => m.name === name);
    const out = { box: [9, 9, 9, -9, -9, -9], wide: 0, low: 9 };
    for (const name of ['car-paint', 'car-trim']) {
      const a = of(name).geometry.attributes.position;
      for (let i = 0; i < a.count; i++) {
        const q = [a.getX(i), a.getY(i), a.getZ(i)];
        q.forEach((v, k) => { out.box[k] = Math.min(out.box[k], v); out.box[k + 3] = Math.max(out.box[k + 3], v); });
        if (q[1] < 0.9) out.wide = Math.max(out.wide, Math.abs(q[0]) * 2);      // not the mirrors
        if (name === 'car-paint' && q[2] > 1.45) out.low = Math.min(out.low, q[1]);
      }
    }
    // Lamps: [head, brake, indicator, reversing] as the lens is told them.
    const lamp = () => Array.from(of('car-lens').geometry.attributes.aLamp.array.slice(0, 4));
    const over = (sec, fn) => { const hi = [0, 0, 0, 0], lo = [9, 9, 9, 9]; T.run(sec, 1 / 30, () => { if (fn) fn(); lamp().forEach((v, k) => { hi[k] = Math.max(hi[k], v); lo[k] = Math.min(lo[k], v); }); }); return { hi, lo }; };
    T.fresh(6, -352); T.run(0.2);
    const c = E.cars.pool.filter((q) => q.key).sort((a, b) => Math.hypot(a.x - S.player.pos.x, a.z - S.player.pos.z) - Math.hypot(b.x - S.player.pos.x, b.z - S.player.pos.z))[0];
    S.player.pos.set(c.x + 4, 0, c.z); T.stick(null);
    out.free = over(2);
    S.player.pos.set(c.x, 0, c.z);
    out.mine = over(1.5, () => T.stick(0));
    out.in = S.player.car;
    T.stick(null); E.cars.setSpeed(9); T.step(1 / 30);
    out.brake = over(0.5, () => T.stick(Math.PI));
    return out;
  });
  const size = [r.box[5] - r.box[2], r.wide, r.box[4]];
  ok('it is the size it drives as', Math.abs(size[0] - 4.29) < 0.03 && Math.abs(size[1] - 1.72) < 0.03 && Math.abs(size[2] - 1.27) < 0.03, `${size.map(f2).join(' x ')} m`);
  ok('nothing of it hangs down behind the back wheels', r.low > 0.365, `${f2(r.low)} m off the road`);
  ok('one you may have winks its indicators', r.free.hi[2] > 0.6 && r.free.lo[2] < 0.05, `${f2(r.free.lo[2])} to ${f2(r.free.hi[2])}`);
  ok('and not once you are in it', r.in === 1 && r.mine.lo[2] === 0 && r.mine.hi[0] > 0.3, `headlamps ${f2(r.mine.hi[0])}`);
  ok('the brake lamps come on when you brake', r.brake.hi[1] > 1 && r.mine.lo[1] < 0.5, `${f2(r.mine.lo[1])} to ${f2(r.brake.hi[1])}`);

  // At both ends (the middle tiers are below, where the cost is): nothing wrong in
  // a shader, and the models are on the card before anybody sees a car.
  for (const [q, name, big] of [['q=0', 'the weakest phone'], ['q=3&detail=1', 'a desktop computer', true]]) {
    const asked = [];
    const p2 = await open(q, { width: 480, height: 222 }, async (p) => {
      p.on('request', (x) => { if (/\/car\//.test(x.url())) asked.push(x.url().split('/').pop().split('?')[0]); });
    });
    const was = errors.length;
    const s2 = await p2.evaluate(() => {
      const E = window.__EMEEM__, S = E.state, T = window.__T, out = { layers: 0, late: 0 };
      // The menu's first picture, and then every model there is at once: nothing may
      // be left to send. (Some are sent before it, with the upscaler's own copies.)
      T.step(1 / 60, true);
      const card = E.engine.renderer.getContext(), make = card.createBuffer.bind(card);
      card.createBuffer = () => { out.late++; return make(); };
      const all = E.cars.group.children.filter((m) => /^car-/.test(m.name) && m.name !== 'car-soft');
      for (const m of all) { out.layers++; m.visible = true; m.count = 1; }
      E.engine.render(1 / 60);
      for (const m of all) { m.visible = false; m.count = 0; }
      card.createBuffer = make;
      T.fresh(6, -352); T.run(0.2);
      const c = E.cars.pool.filter((k) => k.key).sort((a, b) => Math.hypot(a.x - S.player.pos.x, a.z - S.player.pos.z) - Math.hypot(b.x - S.player.pos.x, b.z - S.player.pos.z))[0];
      S.player.pos.set(c.x, 0, c.z);
      T.run(0.6, 1 / 30, () => T.stick(0));
      c.dent[0] = c.dent[1] = c.dent[2] = c.dent[3] = 1;
      T.step(1 / 30, true);
      out.in = S.player.car; out.tri = E.cars.debug().triangles;
      // The finished picture with it and without it: a shader that failed draws nothing.
      const gl = E.engine.renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const look = () => {
        T.step(0, true);
        const V = E.ctx.camera.position.clone().set(c.x, c.y + 0.6, c.z + 1.5).project(E.ctx.camera), px = new Uint8Array(4 * 81);
        gl.readPixels(Math.round((V.x * 0.5 + 0.5) * W) - 4, Math.round((V.y * 0.5 + 0.5) * H) - 4, 9, 9, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
      };
      const a = look();
      E.cars.group.visible = false;
      const b = look();
      E.cars.group.visible = true;
      out.shows = a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / 243;
      return out;
    });
    ok(`it draws on ${name}`, errors.length === was && s2.in === 1 && s2.shows > 8, `${errors.slice(was, was + 1).join('')}${f1(s2.shows)} of 255 from the road behind it`);
    ok('and is on the card before the first run', s2.layers > 9 && s2.late === 0, `${s2.layers} models, ${s2.late} buffers still to send`);
    ok(big ? 'which has the fine model' : 'which never asks for the fine model', big ? s2.tri.hi > 20000 && s2.tri.hi < 45000 && asked.includes('car-hi.bin') : !asked.includes('car-hi.bin'), `${asked.join(', ')}${big ? `: ${s2.tri.hi} triangles` : ''}`);
    await p2.close();
  }

  // Half a file is no file: the street gets plain cars, and they drive.
  const p3 = await open('q=0&post=0', { width: 480, height: 222 }, (p) => p.route('**/car.bin*', async (route) => {
    const got = await route.fetch();
    await route.fulfill({ status: 200, body: (await got.body()).subarray(0, 40000) });
  }));
  const plain = await p3.evaluate(() => {
    const E = window.__EMEEM__, T = window.__T;
    T.drive(0, -765); T.run(1, 1 / 30, () => T.stick(0)); T.step(1 / 30, true);
    return { car: E.state.player.car, v: E.state.player.carSpeed, tri: E.cars.debug().triangles.near };
  });
  ok('with half the file it is a plain car, and it drives', plain.car === 1 && plain.v > 4 && plain.tri < 1500, `${plain.tri} triangles, ${f1(plain.v)} m/s`);
  await p3.close();

  const sizes = await page.evaluate(async () => Promise.all(['car.bin', 'car-hi.bin'].map(async (f) => (await (await fetch(`./assets/car/${f}`)).arrayBuffer()).byteLength)));
  ok('its files are under 700 kB together', sizes[0] + sizes[1] < 700000, `${sizes.join(' and ')} bytes`);
}

// ------------------------------------------------------------- what it costs
if (part('what it costs to draw')) {
{
  console.log('\n== a frozen lake is not a wall ==');
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, was = { ...S.env }, c = T.drive(20, -1372, 0), out = {};
    S.env.weather = 'seasons'; T.events.length = 0; let jerk = 0, v = 0;
    const go = () => { T.stick(0); const n = Math.hypot(S.player.vel.x, S.player.vel.z) || Math.abs(c.v); jerk = Math.max(jerk, v - n); v = n; };
    T.sim(6, go);
    out.crashes = T.count('crash'); out.ice = E.world.iceAt(c.x, c.z - 1.9); out.z = c.z; out.v = Math.abs(c.v); out.jerk = jerk; out.fuel = S.player.fuel; out.dents = Math.max(...c.dent);
    T.sim(4, () => T.stick(Math.PI)); out.back = c.z - out.z; T.stick(null); Object.assign(S.env, was); T.city();
    return out;
  });
  ok('the car runs out over the edge of the ice and comes to rest there', r.ice > 0.3 && r.ice < 0.9 && r.v < 1, `${r.ice.toFixed(2)} of the way in, ${r.v.toFixed(1)} m/s, at ${r.z.toFixed(1)}`);
  ok('without a crash, a dent or a jolt', r.crashes === 0 && r.dents === 0 && r.jerk < 2.5, `${r.crashes} crashes, ${r.jerk.toFixed(1)} m/s lost at once`);
  ok('and it drives away again', r.back > 3, `${r.back.toFixed(1)} m`);
}

  await page.close();
  for (const [w, h] of [[844, 390], [1280, 720]]) {
    const p2 = await open('q=2&post=0', { width: w, height: h });
    const r = await p2.evaluate(() => {
      const E = window.__EMEEM__, S = E.state, T = window.__T;
      const out = { calls: 0, tris: 0, spots: 0 };
      const tri = E.cars.debug().triangles;
      for (const [x, z] of [[6, -352], [28, -392], [6, -738]]) {
        T.fresh(x, z);
        for (let i = 0; i < 20; i++) T.step(1 / 30);
        const c = E.cars.debug().cars.sort((a, b) => Math.hypot(a.x - S.player.pos.x, a.z - S.player.pos.z) - Math.hypot(b.x - S.player.pos.x, b.z - S.player.pos.z))[0];
        S.player.pos.set(c.x, 0, c.z);
        for (let i = 0; i < 30; i++) { T.stick(0); T.away(); T.step(1 / 30); }
        T.step(1 / 30, true);
        out.calls = Math.max(out.calls, E.engine.gpu.calls); out.tris = Math.max(out.tris, E.engine.gpu.triangles);
        out.spots++;
        out.on = (out.on || 0) + S.player.car;
        out.g = E.cars.group.children.filter((m) => m.visible).length;
      }
      T.fresh(0, -640);
      for (let i = 0; i < 20; i++) T.step(1 / 30);
      T.step(1 / 30, true);
      out.beach = { calls: E.engine.gpu.calls, tris: E.engine.gpu.triangles, cars: E.cars.debug().cars.length, drawn: E.cars.group.children.filter((m) => m.visible).length };
      out.tri = tri;
      return out;
    });
    ok(`driving through the city at ${w}x${h}`, r.on === 3 && r.calls < 320 && r.tris < 400000, `${r.calls} draws, ${r.tris} triangles, ${r.g} of the draws are cars`);
    ok('and it adds nothing to the beach', r.beach.cars === 0 && r.beach.drawn === 0 && r.beach.tris < 400000, `${r.beach.calls} draws, ${r.beach.tris} triangles`);
    if (w === 844) ok('a car is under 14,000 triangles close to and far fewer beyond', r.tri.near < 14000 && r.tri.mid < 3600 && r.tri.far < 1300, `${r.tri.near}, ${r.tri.mid} and ${r.tri.far}`);
    await p2.close();
  }
}

ok('no errors on the page', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} of ${checks} FAILED:\n - ${fails.join('\n - ')}` : `\nall ${checks} checks passed`);
process.exit(fails.length ? 1 : 0);
