/**
 * The campaign, played in a real browser.
 *
 *   node tools/campaign.mjs [--url http://127.0.0.1:4213/] [--shots DIR]
 *   node tools/campaign.mjs --bot [--tries 3] [--only peaks-3,city-6]
 *
 * The first form checks the wiring: every screen, one level of every kind of
 * objective taken to its win, failing, retrying, stars, and a reload. It DRIVES
 * state and events, so it proves the rules are connected and nothing about
 * whether a person could do it.
 *
 * The second form is for that. A player that can only do what a thumb can -
 * eight directions and a jump, a new decision eight times a second - plays all
 * thirty levels against the real Protector in the real world, stepped as fast
 * as the machine goes and without drawing. A level it cannot win in a few tries
 * is a level that is wrong.
 */
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt; };
const URL_ = arg('--url', 'http://127.0.0.1:4213/');
const SHOTS = arg('--shots', '');
const BOT = process.argv.includes('--bot');
const PINNED = '/opt/pw-browsers/chromium';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const errors = [];
async function open(size) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/i.test(m.text())) errors.push(m.text()); });
  // Two minutes, because a build with photographs in it has them to load, and
  // software rendering has every shader to compile, before there is a game.
  await page.goto(URL_, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__EMEEM__.campaign, null, { timeout: 120000 });
  return page;
}

/* ================================================================== the bot */
/** Runs inside the page. One attempt at one level; returns how it went. */
function attempt([id, seed, greedy]) {
  const g = window.__EMEEM__;
  const { state: s, ctx, player, monster, boats, falls, emeems, world, campaign: c } = g;
  // The field is dealt with Math.random. Seeded, an attempt can be repeated.
  const real = Math.random;
  let a = seed * 7919 + 13;
  Math.random = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  try {
    c.start(id);
    const DT = 1 / 60;
    const p = s.player.pos;
    const hits = [], lo = { x: 0, y: 0, z: 0 }, hi = { x: 0, y: 0, z: 0 };
    /** 0 open, 1 low enough to hop onto, 2 a wall. */
    const blocked = (x, z) => {
      lo.x = x - 0.5; lo.y = 0.25; lo.z = z - 0.5; hi.x = x + 0.5; hi.y = 1.5; hi.z = z + 0.5;
      let top = 0;
      for (const h of world.queryAABB(lo, hi, hits)) top = Math.max(top, h.max.y);
      return top === 0 ? 0 : top < 1.05 ? 1 : 2;
    };
    const DIRS = [];
    for (let i = 0; i < 8; i++) DIRS.push([Math.sin(i * Math.PI / 4), -Math.cos(i * Math.PI / 4)]);
    // [cars] One player in three takes a car whenever there is one on the way. It
    // is quick, and it is no way to pick eighteen sweets off a pavement.
    const pool = g.cars ? g.cars.pool : [];
    const drives = seed % 3 === 0;
    let left = 0;
    const wrap = (r) => Math.atan2(Math.sin(r), Math.cos(r));
    /** Near enough to a parked car to find yourself in it. */
    const byCar = (x, z) => {
      for (const q of pool) {
        if (!q.key || q.mode !== 'parked' || q.gauge <= 0) continue;
        const dx = x - q.x, dz = z - q.z, sn = Math.sin(q.yaw), cs = Math.cos(q.yaw);
        if (Math.abs(-dx * sn - dz * cs) < 3.1 && Math.abs(dx * cs - dz * sn) < 1.95) return true;
      }
      return false;
    };
    const kids = [], bad = [];
    emeems.group.traverse((o) => { if (o.userData && o.userData.kind) kids.push(o); });

    const careful = seed % 4 > 1;
    // Only someone after all three stars keeps to a level's "never jump".
    const hops = !greedy || !c.objectives.some((q) => q.type === 'nojump');
    let lastDir = -1, stuck = 0, lastX = p.x, lastZ = p.z, wander = 0, close = false, frames = 0;
    const want = (t) => c.objectives.some((o, i) => o.type === t && !o.done && (i === 0 || greedy));
    const wantsPoints = () => want('collect') || want('score') || c.objectives[0].type === 'survive';

    const decide = () => {
      const m = s.monster.pos;
      const dm = Math.hypot(m.x - p.x, m.z - p.z);
      const main = c.objectives[0];
      // --- where to
      let gx = p.x, gz = p.z - 30, pull = 1, hop = false;
      const t = c.target;
      if (t.on) { gx = t.x; gz = t.z; }
      if (!s.player.boat) {
        const reach = t.on || main.type === 'travel' ? 7 : 60;
        let best = Infinity;
        bad.length = 0;
        for (const o of kids) {
          const k = o.userData.kind;
          if (!o.visible) continue;
          if (k === 'amaam') { if (Math.hypot(o.position.x - p.x, o.position.z - p.z) < 6) bad.push(o.position); continue; }
          const x = o.position.x, z = o.position.z, d = Math.hypot(x - p.x, z - p.z);
          if (d > reach) continue;
          const perched = o.position.y > 0.78;
          if (perched && !hops) continue;
          let v = d;
          if (k === 'golden') v = want('golden') || (want('powerup') && !ctx.pickups) ? d * 0.2 : dm < 12 ? d * 0.5 : d * 1.6;
          else if (want('rock')) v = perched ? d * 0.25 : d * 3;
          else if (!wantsPoints()) continue;
          else if (k === 'runner') v = want('score') ? d * 0.6 : d * 1.2;
          // Going on, not back: he is usually behind you.
          v += Math.max(0, z - p.z) * 0.5;
          // Nothing within his reach is worth it.
          if (Math.hypot(x - m.x, z - m.z) < 5) v += 25;
          if (v < best) { best = v; gx = x; gz = z; hop = perched && d < 2.6; }
        }
        if (want('nearmiss')) {
          // Walk up to him, stand and let him come the last of it, then go.
          if (dm < 3) close = true;
          if (dm > 7) close = false;
          if (!close && dm > 6.5) { gx = m.x; gz = m.z; pull = 1.5; }
          else if (!close) { s.input.x = 0; s.input.z = 0; return; }
        }
      }
      if (wander > 0) wander--;
      if (s.player.car) { steer(gx, gz, m); return; }
      // [cars] A car nearer than he is, and somewhere to go: take it.
      let ride = false;
      if (drives && s.time > left && dm < 22 && !want('nearmiss')) {
        for (const q of pool) {
          if (!q.key || q.mode !== 'parked' || q.gauge < 0.3) continue;
          const d = Math.hypot(q.x - p.x, q.z - p.z);
          if (d < 14 && d * 1.2 < Math.hypot(q.x - m.x, q.z - m.z)) { gx = q.x; gz = q.z; ride = true; }
        }
      }
      // --- which of eight ways gets there without meeting a trunk or him.
      // Each is played out for a second and a bit, with him running straight at
      // you and losing time in whatever is in his way: what anyone does by eye.
      const gd = Math.hypot(gx - p.x, gz - p.z) || 1;
      let bi = 0, bv = -Infinity;
      const chasing = want('nearmiss') && !close;
      const keep = c.objectives.some((q) => q.type === 'far' && !q.failed) ? 7 : 4.5;
      const his = s.monster.slowT > 0 ? s.monster.speed * 0.35 : s.monster.speed;
      const STEP = 0.2;
      const boat = !!s.player.boat;
      for (let i = 0; i < 8; i++) {
        // Straight on, or for a careful player the same with a turn half-way: one
        // move ahead sees a dune, and only two see the way round it. Careful
        // ones live longer and dither more, so the suite sends both.
        const turns = boat || !careful ? 0 : 2;
        for (let turn = -turns; turn <= turns; turn++) {
          let x = p.x, z = p.z, mx = m.x, mz = m.z, near = 99, wall = 0, wet = 0, sour = 0;
          const steps = boat ? 1 : careful ? 11 : 7;
          for (let k = 1; k <= steps; k++) {
            const [dx, dz] = DIRS[k > 5 ? (i + turn + 8) % 8 : i];
            const nx = x + dx * 7.2 * STEP, nz = z + dz * 7.2 * STEP;
            // Up on something already, only what is taller than it is in the way.
            const b = boat ? 0 : ride && byCar(nx, nz) ? 0 : byCar(nx, nz) && !byCar(p.x, p.z) ? 2 : blocked(nx, nz);
            if (b === 2 || (b === 1 && p.y < 0.3 && !hops)) wall += k === 1 ? 2 : 1; else { x = nx; z = nz; }
            if (ctx.world.waterAt && ctx.world.waterAt(x, z) > 0.5) wet++;
            const md = Math.hypot(x - mx, z - mz) || 1;
            const v = his * (blocked(mx + (x - mx) / md, mz + (z - mz) / md) ? 0.55 : 1) * STEP;
            mx += (x - mx) / md * v; mz += (z - mz) / md * v;
            near = Math.min(near, Math.hypot(x - mx, z - mz));
            if (k < 5) for (const q of bad) if (Math.hypot(q.x - x, q.z - z) < 1.35) sour = 0.5;
          }
          const end = Math.hypot(x - mx, z - mz);
          let v = pull * (gd - Math.hypot(gx - x, gz - z)) / (careful ? 8 : 10) - sour;
          if (hop) v += wall * 0.1; else v -= wall * 0.12;
          if (wet && !boat && !(t.on && t.kind === 'canoe' && t.dist < 8)) v -= wet * 0.4;
          if (!chasing && !boat) {
            if (near < keep) v -= (keep - near) * 0.6;
            if (end < 9) v -= (9 - end) * 0.09;
          }
          if (wander > 0) v += ((i * 5 + seed + (frames >> 6)) % 8) * 0.3;
          // Sticking with it, all else being equal. Nobody's thumb flutters.
          if (i === lastDir) v += 0.08;
          if (v > bv) { bv = v; bi = i; }
        }
      }
      s.input.x = Math.sign(Math.round(DIRS[bi][0] * 10));
      s.input.z = -Math.sign(Math.round(DIRS[bi][1] * 10));
      lastDir = bi;
      const [fx, fz] = DIRS[bi];
      const low = hops && !boat && p.y < 0.3 && (blocked(p.x + fx * 0.8, p.z + fz * 0.8) === 1 || blocked(p.x + fx * 1.5, p.z + fz * 1.5) === 1);
      if ((hop || low) && s.player.grounded) s.input.jumpPressed = true;
      // Wedged behind something: a person jumps at it or tries another way.
      const went = Math.hypot(p.x - lastX, p.z - lastZ);
      lastX = p.x; lastZ = p.z;
      stuck = went < 0.12 ? stuck + 1 : 0;
      if (stuck > 3 && !s.player.boat) {
        wander = 7; stuck = 0;
        if (hops) s.input.jumpPressed = true;
      }
    };

    /**
     * [cars] The same eight ways, but it is a car that has to go there: it has a
     * nose to bring round and a speed to lose, so each is driven on paper first.
     */
    const steer = (gx, gz, m) => {
      const v0 = s.player.carSpeed, gd = Math.hypot(gx - p.x, gz - p.z);
      let bi = -1, bv = -Infinity;
      for (let i = 0; i < 8; i++) {
        const stick = Math.atan2(-DIRS[i][0], -DIRS[i][1]);
        let x = p.x, z = p.z, yaw = s.player.yaw, v = v0, mx = m.x, mz = m.z, hit = 0, near = 99, best = gd;
        const back = Math.abs(wrap(stick - yaw)) > 2.0;
        for (let k = 0; k < 18; k++) {
          const T = 0.12;
          v = back ? Math.max(-4, v - (v > 0 ? 15 : 5.6) * T) : Math.min(13, v + 6 * (1 - 0.8 * (v / 13) ** 2) * T);
          const d = wrap(stick + (back ? Math.PI : 0) - yaw);
          yaw += Math.max(-1, Math.min(1, d / 0.42)) * Math.min(1.55, Math.abs(v) / 5) * T;
          x -= Math.sin(yaw) * v * T; z -= Math.cos(yaw) * v * T;
          for (const e of [-1.5, 0, 1.5]) if (blocked(x - Math.sin(yaw) * e, z - Math.cos(yaw) * e)) { hit = 1 - k / 20; break; }
          if (hit) break;
          const md = Math.hypot(x - mx, z - mz) || 1;
          mx += (x - mx) / md * s.monster.speed * T; mz += (z - mz) / md * s.monster.speed * T;
          near = Math.min(near, md);
          best = Math.min(best, Math.hypot(gx - x, gz - z));
        }
        let w = (gd - best) / 12 - hit * (Math.abs(v0) > 5 ? 4 : 2);
        if (near < 7) w -= (7 - near) * 0.8;
        if (i === lastDir) w += 0.1;
        if (w > bv) { bv = w; bi = i; }
      }
      lastDir = bi;
      s.input.x = Math.sign(Math.round(DIRS[bi][0] * 10));
      s.input.z = -Math.sign(Math.round(DIRS[bi][1] * 10));
      // Far enough from him, and what you came for is on foot: get out.
      const dm = Math.hypot(m.x - p.x, m.z - p.z);
      if (!drives || (dm > 26 && gd < 9) || (Math.abs(v0) < 0.5 && s.player.fuel < 0.2 && dm > 12)) { s.input.jumpPressed = true; left = s.time + 6; }
    };

    let minDist = 99, wheel = 0, bangs = 0;
    const off = g.bus.on('crash', () => { bangs++; });
    while ((s.phase === 'playing' || s.phase === 'falling') && frames < 60 * 200) {
      let dt = DT * falls.update(DT, ctx);
      s.dt = dt;
      if (s.phase === 'playing') {
        if (frames % 8 === 0 || (want('nearmiss') && !close && frames % 3 === 0)) decide();
        s.time += dt; s.stats.runTime = s.time;
        for (let k = 0; k < 2 && s.phase === 'playing'; k++) { player.fixedUpdate(dt / 2, ctx); monster.fixedUpdate(dt / 2, ctx); }
        world.update(dt, ctx); boats.update(dt, ctx);
        if (ctx.pickups) ctx.pickups.update(dt, ctx);
        if (ctx.hazards) ctx.hazards.update(dt, ctx);
        emeems.update(dt, ctx);
        c.update(dt);
        if (s.player.car) wheel += dt;
        minDist = Math.min(minDist, s.monster.distanceToPlayer);
      }
      frames++;
    }
    if (typeof off === 'function') off();
    return {
      wheel, bangs,
      won: c.status === 'won', stars: c.result ? c.result.mask : 0, time: s.time, reason: c.reason || s.phase, score: s.score,
      got: c.objectives.map((o) => `${o.type} ${Math.floor(o.value)}/${o.target}${o.failed ? 'x' : ''}`).join(', '),
      ahead: c.level.spawn.z - p.z, minDist,
    };
  } finally {
    Math.random = real;
    s.input.x = 0; s.input.z = 0; s.input.jumpPressed = false;
    s.phase = 'menu';
  }
}

if (BOT) {
  const page = await open({ width: 320, height: 160 });
  const tries = Number(arg('--tries', '4'));
  const only = arg('--only', '');
  const ids = (await page.evaluate(() => window.__EMEEM__.campaign.LEVELS.map((l) => l.id))).filter((i) => !only || only.split(',').includes(i));
  console.log('\n== thirty levels, played by thumbs ==');
  for (const id of ids) {
    let won = 0, best = Infinity, seen = 0;
    const log = [];
    for (let t = 0; t < tries; t++) {
      // Every other try goes for the bonuses too.
      const r = await page.evaluate(attempt, [id, t + 1, t % 2 === 0]);
      if (r.won) { won++; best = Math.min(best, r.time); seen |= r.stars; }
      log.push(`${r.won ? 'won' : r.reason} ${r.time.toFixed(0)}s [${r.got}] ahead ${r.ahead.toFixed(0)} nearest ${r.minDist.toFixed(1)}${r.wheel > 0 ? `, ${r.wheel.toFixed(0)} s at the wheel, ${r.bangs} crashes` : ''}`);
    }
    ok(`${id} can be won`, won > 0, `${won} of ${tries}, best ${Number.isFinite(best) ? best.toFixed(0) + ' s' : '-'}, missions seen done ${[1, 2, 4].map((b) => (seen & b ? '*' : '.')).join('')}`);
    if (process.argv.includes('-v')) for (const l of log) console.log('          ' + l);
  }
} else {
  /* ============================================================ the wiring */
  const G = (page, fn, a) => page.evaluate(fn, a);
  const screen = (page) => page.evaluate(() => window.__EMEEM__.levels.screen());
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
  const card = '.emhud-ov:not(.emhud-off)';
  /** Everything a thumb can press must be 44 px or more, on screen, uncovered. */
  const targets = (page) => page.evaluate(() => {
    const bad = [];
    for (const b of document.querySelectorAll('#ui-root button')) {
      const r = b.getBoundingClientRect();
      const cs = getComputedStyle(b);
      if (!r.width || cs.visibility !== 'visible' || b.disabled || b.closest('.emhud-off,.emlv-off')) continue;
      if (r.width < 44 || r.height < 44) bad.push(`${b.textContent.trim()} is ${r.width.toFixed(0)}x${r.height.toFixed(0)}`);
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue; // scrolled away
      const top = document.elementFromPoint(x, y);
      if (!top || !b.contains(top)) bad.push(`${b.textContent.trim()} is covered by ${top && top.className}`);
    }
    return bad;
  });

  const page = await open({ width: 1040, height: 480 });
  await G(page, () => { window.__EMEEM__.CONFIG.monster.baseSpeed = 0; });

  console.log('\n== the way in ==');
  await page.waitForSelector(card);
  const names = await page.$$eval(`${card} button`, (b) => b.map((x) => x.textContent.trim()));
  ok('PLAY, LEVELS, ENDLESS and LEARN', names.length === 4 && names.includes('Learn') && names.some((n) => /^Play\s*Level 1/.test(n)) && names.includes('Levels') && names[0] === 'Play Endless', names.join(' | '));
  ok('start card targets', (await targets(page)).length === 0, (await targets(page)).join('; '));
  await shot(page, 'land-1-start');
  await page.locator('button', { hasText: /play/i }).first().click();
  await page.waitForFunction(() => window.__EMEEM__.state.time > 0.3);
  ok('one tap is endless, as before', await G(page, () => { const { state: s, campaign: c } = window.__EMEEM__; return s.phase === 'playing' && s.mode === 'endless' && c.level === null && s.threat.cap === 99 && c.objectives.length === 3; }));
  await shot(page, 'land-7-endless');
  await G(page, () => window.__EMEEM__.bus.emit('nav', { to: 'menu' }));
  await page.waitForSelector(card);
  await page.click('.emhud-main >> visible=true');
  await page.waitForFunction(() => window.__EMEEM__.levels.screen() === 'briefing');
  ok('PLAY opens the next level\'s briefing', (await page.textContent('.emlv-panel h2')) === 'Into the Pines');
  ok('briefing targets', (await targets(page)).length === 0, (await targets(page)).join('; '));
  ok('and nothing is running behind it', await G(page, () => window.__EMEEM__.state.phase === 'menu'));
  await page.click('[data-act=start]');
  await page.waitForFunction(() => window.__EMEEM__.state.mode === 'campaign' && window.__EMEEM__.state.time > 0.2);

  console.log('\n== one level of every kind, to its win ==');
  /**
   * What finishes each kind, as the game itself would see it. `walk` puts the
   * hand on the arrow's target and lets the real code notice.
   */
  const RUNS = {
    collect: 'pines-1', survive: 'pines-3', rock: 'pines-4', travel: 'pines-5', lantern: 'pines-6', golden: 'peaks-1', score: 'peaks-2',
    nearmiss: 'peaks-3', powerup: 'peaks-4', exit: 'peaks-6', boat: 'shore-2', key: 'shore-4', falls: 'shore-6',
  };
  for (const [type, id] of Object.entries(RUNS)) {
    const r = await G(page, async ([t, lv]) => {
      const g = window.__EMEEM__;
      const { state: s, bus, campaign: c } = g;
      const events = [];
      const off1 = bus.on('missioncomplete', (e) => events.push(e));
      c.start(lv);
      // The real Protector stands still for these; the bot is where he plays.
      const frame = () => new Promise((r2) => requestAnimationFrame(r2));
      const until = async (fn, act) => { for (let i = 0; i < 700; i++) { if (fn()) return true; if (act) act(i); await frame(); } return false; };
      const main = c.objectives[0];
      const alive = () => { s.monster.pos.x = s.player.pos.x + 25; s.monster.pos.z = s.player.pos.z + 25; };
      const give = (e) => { const p = s.player.pos; if (e.points > 0) s.score += e.points; bus.emit('collect', { x: p.x, y: 0.5, z: p.z, ...e }); };
      await frame();
      const act = {
        collect: () => give({ kind: 'emeem', points: 1 }),
        golden: () => give({ kind: 'golden', points: 0 }),
        score: () => give({ kind: 'runner', points: 3 }),
        rock: () => give({ kind: 'emeem', points: 1, perch: 1.1 }),
        powerup: () => (g.ctx.pickups ? bus.emit('powerup', { kind: 'boots' }) : give({ kind: 'golden', points: 0 })),
        survive: () => { s.time += 0.5; alive(); },
        travel: () => { s.player.pos.z -= 3; alive(); },
        nearmiss: (i) => { const d = i % 6 < 3 ? 2.4 : 9; s.monster.pos.x = s.player.pos.x + d; s.monster.pos.z = s.player.pos.z; s.monster.distanceToPlayer = d; c.update(0.016); },
        lantern: () => { const q = c.target; if (q.on) { s.player.pos.x = q.x; s.player.pos.z = q.z; } alive(); },
      }[t];
      const walk = act || (() => { const q = c.target; if (q.on) { s.player.pos.x = q.x; s.player.pos.z = q.z; } alive(); });
      let done;
      if (t === 'boat' || t === 'falls') {
        // Onto the mooring, aboard by the real test for it, then the seam the
        // water suite uses: put the hull near the end and let it arrive.
        await until(() => s.player.boat, walk);
        const centre = lv === 'shore-2' ? -1432 : -280;
        g.boats.placeRider(s.player.pos.x, centre - 26);
        done = await until(() => s.phase === 'won', () => { s.input.z = 1; alive(); });
        s.input.z = 0;
      } else done = await until(() => s.phase === 'won' || s.phase === 'dead', walk);
      off1 && typeof off1 === 'function' && off1();
      return { done, phase: s.phase, value: main.value, target: main.target, ev: events.find((e) => e.level === lv) || null, stars: c.result && c.result.stars, saved: c.save.data.stars[lv] | 0, time: s.time };
    }, [type, id]);
    ok(`${type} (${id})`, r.phase === 'won' && r.saved & 1 && r.ev && r.ev.stars === r.stars, `${r.phase}, ${r.value}/${r.target}, ${r.stars} stars, ${r.time.toFixed(0)} s`);
    if (type === 'collect') {
      await page.waitForFunction(() => window.__EMEEM__.levels.screen() === 'results');
      const before = await G(page, () => { const p = window.__EMEEM__.state.player; return [p.pos.x, p.pos.z, window.__EMEEM__.state.time]; });
      await G(page, () => { const g = window.__EMEEM__; g.bus.emit('caught', {}); });
      await page.waitForTimeout(400);
      const after = await G(page, () => { const g = window.__EMEEM__, p = g.state.player; return [p.pos.x, p.pos.z, g.state.time, g.state.phase, g.levels.screen()]; });
      ok('a win is frozen: no clock, no drift, no catching', after[2] === before[2] && Math.hypot(after[0] - before[0], after[1] - before[1]) < 0.3 && after[3] === 'won' && after[4] === 'results', JSON.stringify(after));
    }
  }

  console.log('\n== losing, and trying again ==');
  const lose = await G(page, async () => {
    const g = window.__EMEEM__, { state: s, bus, campaign: c } = g;
    const evs = []; bus.on('missionfailed', (e) => evs.push(e));
    c.start('pines-2');
    bus.emit('collect', { kind: 'amaam', points: -2 });
    const t0 = performance.now();
    bus.emit('caught', {});
    while (!document.querySelector('.emhud-ov:not(.emhud-off)') && performance.now() - t0 < 9000) await new Promise(requestAnimationFrame);
    return { held: performance.now() - t0, evs, phase: s.phase, saved: c.save.data.stars['pines-2'] | 0 };
  });
  ok('caught: failed, unsaved, card held three seconds', lose.evs[0] && lose.evs[0].reason === 'caught' && lose.phase === 'dead' && lose.saved === 0 && lose.held > 2900, JSON.stringify(lose));
  await page.waitForTimeout(400);
  await shot(page, 'land-6-caught');
  ok('game-over targets', (await targets(page)).length === 0, (await targets(page)).join('; '));
  await page.click('text=Try again');
  await page.waitForFunction(() => window.__EMEEM__.state.phase === 'playing');
  ok('Try again is the same level, clean', await G(page, () => { const c = window.__EMEEM__.campaign; return c.level.id === 'pines-2' && c.status === 'running' && !c.objectives[1].failed && c.objectives[0].value === 0; }));
  await G(page, () => { const g = window.__EMEEM__; g.campaign.start('peaks-6'); g.state.time = 54.9; });
  await page.waitForFunction(() => window.__EMEEM__.campaign.reason === 'time', null, { timeout: 200000 });
  await page.waitForSelector(card);
  ok('out of time says so', /out of time/i.test(await page.textContent(card)) && await G(page, () => window.__EMEEM__.state.phase === 'dead'));
  // Ashore on the far side of the lake with no canoe under you: a crossing level
  // cannot be won from there, so it has to end rather than wait to be caught.
  await page.click('text=Try again');
  await G(page, () => {
    const g = window.__EMEEM__, s = g.state;
    g.campaign.start('shore-2');
    const shore = s.player.pos.z;
    s.monster.pos.z = shore + 60; s.player.pos.z = -1432 - 60; g.world.primeAround(s.player.pos.x, s.player.pos.z, 0);
  });
  await page.waitForFunction(() => window.__EMEEM__.campaign.reason !== '', null, { timeout: 200000 });
  await page.waitForSelector(card);
  ok('past the lake without crossing it says so', /missed it/i.test(await page.textContent(card)) && await G(page, () => window.__EMEEM__.campaign.reason === 'missed' && window.__EMEEM__.state.phase === 'dead'));
  await page.waitForTimeout(400);
  await shot(page, 'land-6-missed');
  ok('and the endless record is untouched', await G(page, () => window.__EMEEM__.state.best === 0 && !Number(localStorage.getItem('emeem.best'))));

  console.log('\n== stars ==');
  await G(page, () => {
    const g = window.__EMEEM__, { bus, campaign: c } = g;
    c.save.data.stars = {}; c.start('pines-2');
    bus.emit('collect', { kind: 'amaam', points: -2 });
    for (let i = 0; i < 8; i++) bus.emit('collect', { kind: 'emeem', points: 1 });
  });
  await page.waitForFunction(() => window.__EMEEM__.levels.screen() === 'results');
  ok('two of three', await page.$$eval('.emlv-big .emlv-star', (s) => s.map((x) => (x.classList.contains('emlv-got') ? 1 : 0)).join('')) === '101');
  await page.waitForTimeout(1900);
  ok('results targets', (await targets(page)).length === 0, (await targets(page)).join('; '));
  await shot(page, 'land-5-results');
  await page.click('[data-act=retry]');
  await page.waitForFunction(() => window.__EMEEM__.state.phase === 'playing');
  await G(page, () => { const g = window.__EMEEM__; for (let i = 0; i < 8; i++) g.bus.emit('collect', { kind: 'emeem', points: 1 }); });
  await page.waitForFunction(() => window.__EMEEM__.levels.screen() === 'results');
  ok('retry adds the missing one', await G(page, () => window.__EMEEM__.campaign.save.data.stars['pines-2'] === 7));
  await page.click('[data-act=next]');
  await page.waitForFunction(() => window.__EMEEM__.levels.screen() === 'briefing');
  ok('NEXT is the next level', (await page.textContent('.emlv-panel h2')) === 'Keep Moving');

  console.log('\n== a reload, and a broken save ==');
  await G(page, () => {
    const c = window.__EMEEM__.campaign, d = c.save.data;
    Object.assign(d.stars, { 'pines-1': 7, 'pines-2': 7, 'pines-3': 5, 'pines-4': 3, 'pines-5': 7, 'pines-6': 1 });
    d.bank = 45; c.save.setBest(34); c.chooseLook('tanned');
  });
  await page.reload({ timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 240000 });
  ok('stars, bank, best and look are still there', await G(page, () => { const { campaign: c, state: s } = window.__EMEEM__; return c.stars() === 14 && c.save.data.bank === 45 && s.best === 34 && s.cosmetic.id === 'tanned'; }));
  await page.waitForTimeout(300);
  await shot(page, 'land-1-start-later');
  await page.click(`${card} >> text=Levels`);
  await page.waitForFunction(() => window.__EMEEM__.levels.screen() === 'map');
  await page.waitForTimeout(350);
  await shot(page, 'land-2-map');
  ok('the map opens on the chapter you are in', (await page.textContent('.emlv-page h3')) === 'Broken Peaks');
  ok('map targets', (await targets(page)).length === 0, (await targets(page)).join('; '));
  await page.click('.emlv-tab >> nth=2');
  await page.waitForTimeout(100);
  await shot(page, 'land-2-map-locked');
  ok('a shut chapter says what opens it', /18 stars/.test(await page.textContent('.emlv-gate')) && await page.$$eval('.emlv-lvl', (b) => b.every((x) => x.disabled)));
  await page.click('.emlv-tab >> nth=5');
  await page.click('[data-look=default]');
  await page.waitForTimeout(100);
  await shot(page, 'land-2-hand');
  ok('changing hands', await G(page, () => window.__EMEEM__.state.cosmetic.id === 'default') && await page.$eval('[data-look=bronze]', (b) => b.disabled));
  await page.click('.emlv-tab >> nth=1');
  await page.click('[data-level=peaks-1]');
  await page.waitForTimeout(350);
  await shot(page, 'land-3-briefing');
  await page.click('[data-act=start]');
  await page.waitForFunction(() => window.__EMEEM__.state.time > 0.4);

  /** Nothing the tracker draws may touch anything that was here first. */
  const overlaps = () => page.evaluate(() => {
    const box = (sel) => { const e = document.querySelector(sel); return e ? e.getBoundingClientRect() : null; };
    const hit = (a, b) => a && b && a.width && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const mine = { tracker: box('.emlv-track'), toast: box('.emlv-toast') };
    const theirs = { score: box('.emhud-score'), threat: box('.emhud-bar'), portrait: box('.emhud-portframe'), pad: box('.emtc-pad') || box('.emtc-cross'), jump: box('.emtc-jump') };
    const out = [];
    for (const m in mine) for (const t in theirs) if (hit(mine[m], theirs[t])) out.push(`${m} on ${t}`);
    if (hit(mine.tracker, mine.toast)) out.push('toast on tracker');
    return { out, missing: Object.keys(theirs).filter((t) => !theirs[t]) };
  });
  for (const [w, h] of [[1040, 480], [412, 915], [844, 390], [740, 340], [667, 375], [360, 640]]) {
    await page.setViewportSize({ width: w, height: h });
    // The message is timed by the clock on the wall and the run by its frames, so
    // on a slow machine it has to be asked for once the run is already going.
    await G(page, () => { window.__EMEEM__.campaign.start('peaks-6'); });
    await page.waitForFunction(() => window.__EMEEM__.state.time > 0.4);
    await G(page, () => { window.__EMEEM__.bus.emit('collect', { kind: 'amaam', points: -2 }); });
    await page.waitForFunction(() => document.querySelector('.emlv-toast.emlv-on'));
    await page.waitForTimeout(300);
    const o = await overlaps();
    ok(`tracker and toast clear of everything at ${w}x${h}`, o.out.length === 0 && o.missing.length === 0, [...o.out, ...o.missing.map((m) => `no ${m}`)].join(', '));
    await shot(page, `run-${w}x${h}`);
  }

  await G(page, () => localStorage.setItem('emeem.save', '{"v":1,"best":34,"stars":{"pi'));
  await page.reload({ timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 240000 });
  ok('half a save: the game starts, the best survives', await G(page, () => window.__EMEEM__.state.best === 34 && window.__EMEEM__.campaign.stars() === 0 && !!document.querySelector('.emhud-ov:not(.emhud-off)')));
  await page.close();

  if (SHOTS) {
    console.log('\n== portrait, for the photographs ==');
    const pp = await open({ width: 412, height: 915 });
    await G(pp, () => {
      const c = window.__EMEEM__.campaign, d = c.save.data;
      Object.assign(d.stars, { 'pines-1': 7, 'pines-2': 7, 'pines-3': 5, 'pines-4': 3, 'pines-5': 7, 'pines-6': 1 });
      d.bank = 45; window.__EMEEM__.state.best = 34; window.__EMEEM__.bus.emit('nav', { to: 'menu' });
    });
    const snap = async (n) => { await pp.waitForTimeout(400); await pp.screenshot({ path: `${SHOTS}/port-${n}.png` }); const t = await targets(pp); ok(`portrait ${n} targets`, t.length === 0, t.join('; ')); };
    await snap('1-start');
    await G(pp, () => window.__EMEEM__.levels.openMap(0)); await snap('2-map');
    await G(pp, () => window.__EMEEM__.levels.openMap(3)); await snap('2-map-locked');
    await G(pp, () => window.__EMEEM__.levels.openMap(5)); await snap('2-hand');
    await G(pp, () => window.__EMEEM__.levels.openBrief('shore-4')); await snap('3-briefing');
    await G(pp, () => { const g = window.__EMEEM__; g.campaign.start('peaks-1'); for (let i = 0; i < 10; i++) g.bus.emit('collect', { kind: 'emeem', points: 1 }); for (let i = 0; i < 2; i++) g.bus.emit('collect', { kind: 'golden', points: 0 }); });
    await pp.waitForFunction(() => window.__EMEEM__.levels.screen() === 'results'); await pp.waitForTimeout(2000);
    await snap('5-results');
    await G(pp, () => { const g = window.__EMEEM__; g.bus.emit('start'); g.bus.emit('collect', { kind: 'emeem', points: 1 }); g.bus.emit('caught', {}); });
    await pp.waitForSelector(card, { timeout: 9000 });
    await snap('8-over');
    await pp.close();
  }
}

ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED:\n  ${fails.join('\n  ')}` : '\nCampaign suite passed.');
process.exit(fails.length ? 1 : 0);
