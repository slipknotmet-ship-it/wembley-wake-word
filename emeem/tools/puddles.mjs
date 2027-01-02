/**
 * EMEEM - puddles that move and water that splashes, verified in the real game.
 *
 * Whether a splash looks like water is for eyes. What can be counted is counted here: that
 * there are rings while it rains and none soon after, that everybody who steps into a puddle
 * splashes and nobody who steps beside one, that the lake, ice and snow are left alone, and
 * what all of it costs. Who threw what is not taken from the code's own word for it: the
 * cards themselves are looked at, and each has to begin where there is water.
 *
 * As in the other suites the frame loop is held and handed its clock by this file.
 *
 * Usage: node tools/puddles.mjs [--url http://127.0.0.1:4199/] [--only parts]
 *        parts: rain,steps,keep,cost,thirteen      --q 0,3: for cost, only those levels
 */
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const URL_ = arg('--url') || 'http://127.0.0.1:4199/';
const ONLY = arg('--only') ? arg('--only').split(',') : null;
const part = (n) => !ONLY || ONLY.includes(n);
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail ? ': ' + detail : ''));
};
const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'],
});
const errors = [];
async function open(query) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || (/GL_INVALID|shader|THREE\.WebGL/i.test(t) && !/KHR_parallel/.test(t))) errors.push(t.slice(0, 300)); });
  await page.addInitScript(() => {
    let q = [];
    window.__held = null;
    window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; };
  });
  await page.goto(`${URL_}${URL_.includes('?') ? '&' : '?'}${query}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 180000, polling: 100 });
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, draw = E.engine.render, R = E.engine.renderer, gl = R.getContext(), W = E.world.puddles;
    const data = W.mesh.geometry.attributes.aA.data.array, real = E.monster.fixedUpdate;
    E.engine.setPortraitRect(null); E.engine.setPortraitRect = () => {};
    let now = performance.now() + 1e5;
    const T = window.__T = {
      W, him: null,
      key: (c, d) => window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c, key: c, bubbles: true })),
      step(n = 1, each, dt = 1 / 30) { for (let i = 0; i < n; i++) { E.engine.render = () => {}; now += 1000 * dt; window.__held(now); if (each && each(i) === false) break; } E.engine.render = draw; },
      drawn(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) { now += 1000 * dt; window.__held(now); } },
      begin(x, z, weather = 'rain', time = 'day', steps = 50) {
        for (const k of ['KeyW', 'KeyS', 'Space']) T.key(k, false);
        T.him = (m, p) => { m.pos.set(p.pos.x + 6, 0, p.pos.z + 45); m.vel.set(0, 0, 0); };
        S.env.weather = weather; S.env.time = time; S.spawn.x = x; S.spawn.z = z; S.mode = 'endless'; E.startRun(); S.env.weather = weather; S.env.time = time; S.phase = 'playing'; S.spawn.x = S.spawn.z = 0;
        T.step(steps);
      },
      /** Nearest place to (x, z) with water (or without any) all along a lane of so many metres toward -z. */
      lane(x, z, water, long, wide = 0.4) {
        let best = null, near = 1e9;
        for (let b = -26; b <= 26; b += 0.5) for (let a = -9; a <= 9; a += 0.5) {
          const d = Math.hypot(a, b); if (d >= near) continue;
          let good = true;
          for (let s = 0; good && s <= long; s += 0.35) for (const w of [-wide, 0, wide]) {
            const X = x + a + w, Z = z + b - s;
            if ((W.standsAt(X, Z) > 0.02) !== water || (!water && W.standsAt(X, Z) > 0) || E.world.queryAABB({ x: X - 0.3, y: 0.1, z: Z - 0.3 }, { x: X + 0.3, y: 1.2, z: Z + 0.3 }, []).length) { good = false; break; }
          }
          if (good) { near = d; best = { x: x + a, z: z + b }; }
        }
        return best;
      },
      /** Everything thrown since T.mark(): how many, and how many of them not out of water. */
      mark() { T.was = { ...W.info() }; for (let i = 0; i < W.splash.size.thrown; i++) data[i * 12 + 3] = -99; },
      since() {
        const i = W.info(), o = {}; for (const k of ['hand', 'him', 'friend', 'land', 'car', 'mist', 'thrown']) o[k] = i[k] - T.was[k];
        o.beside = 0; o.cards = 0; o.sheets = 0; o.sheetsBeside = 0; o.who = ['hand', 'him', 'friend', 'land', 'car', 'mist'].filter((k) => o[k] > 0).join('+'); o.spots = [];
        for (let k = 0; k < W.splash.size.thrown; k++) {
          const q = k * 12; if (data[q + 3] < -50) continue;
          o.cards++;
          let wet = false; for (let a = 0; a < 9 && !wet; a++) wet = W.standsAt(data[q] + (a ? Math.cos(a) * 0.45 : 0), data[q + 2] + (a ? Math.sin(a) * 0.45 : 0)) > 0;
          // Tyres raise fine mist and a few beads off any wet street. A sheet of water only comes out of a puddle.
          const sheet = data[q + 9] === 1 || data[q + 9] === 4; if (sheet) o.sheets++;
          if (!wet) { o.beside++; if (sheet) o.sheetsBeside++; if (o.spots.length < 3 || sheet) o.spots[Math.min(o.spots.length, 3)] = [+data[q].toFixed(1), +data[q + 2].toFixed(1), data[q + 9]]; }
        }
        o.rings = i.rings; o.tracks = i.tracks;
        return o;
      },
      put(at) { S.player.pos.x = at.x; S.player.pos.z = at.z; S.player.vel.set(0, 0, 0); T.step(3); },
      shot() { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(w * h * 4); draw(0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return { w, h, b }; },
      /** Share of the lower part of the picture that changed, and by how much where it did. */
      diff(a, b) { let n = 0, sum = 0; const end = a.w * Math.round(a.h * 0.64) * 4; for (let i = 0; i < end; i += 4) { const d = (Math.abs(a.b[i] - b.b[i]) + Math.abs(a.b[i + 1] - b.b[i + 1]) + Math.abs(a.b[i + 2] - b.b[i + 2])) / 3; if (d > 3) { n++; sum += d; } } return { share: n / (end / 4), by: n ? sum / n : 0 }; },
    };
    E.monster.fixedUpdate = function (...a) { if (!T.him) return real.apply(this, a); T.him(S.monster, S.player); S.monster.proximity = 0; S.monster.distanceToPlayer = 40; return undefined; };
  });
  return page;
}
const pct = (d) => `${(d.share * 100).toFixed(1)}% of the picture, by ${d.by.toFixed(0)} of 255`;

/* --------------------------------------------------------------------- the rain */
if (part('rain') || part('steps') || part('keep')) {
  const page = await open('q=2&post=0');
  if (part('rain')) {
    console.log('\n== the rain on them ==');
    const r = await page.evaluate(() => {
      const T = window.__T, E = window.__EMEEM__, S = E.state, D = T.W.splash.uniforms.uDrops, out = {};
      T.begin(-6, -352, 'rain', 'day', 60); out.rain = D.value; T.drawn(2);
      const a = T.shot(), keep = D.value; D.value = 0; const b = T.shot(); D.value = keep; out.seen = T.diff(a, b);
      // A moment later they are other rings.
      T.drawn(4); out.move = T.diff(a, T.shot());
      const on = T.W.mesh.visible; T.W.mesh.visible = false; const c = T.shot(); T.W.mesh.visible = true; out.crowns = { on, ...T.diff(T.shot(), c) };
      S.env.weather = 'clear'; let stop = -1, dry = -1, t = 0;
      T.step(900, () => { t += 1 / 30; if (stop < 0 && E.engine.look.rain < 0.02) stop = t; if (stop >= 0 && dry < 0 && D.value < 0.004) { dry = t; return false; } return true; });
      out.calm = dry - stop; out.stop = stop;
      T.step(3); out.off = !T.W.mesh.visible;
      T.begin(-6, -352, 'clear'); out.clear = D.value; out.clearOn = T.W.mesh.visible; out.stands = !!T.lane(-6, -358, true, 1);
      for (const [n, x, z] of [['wood', 0, -40], ['rocks', 0, -190]]) { T.begin(x, z, 'rain'); const l = T.lane(x, z - 4, true, 0.5, 0.2); out[n] = { drops: D.value, pool: !!l }; }
      return out;
    });
    ok('it rains, and there are rings on the water', r.rain > 0.9 && r.seen.share > 0.03, pct(r.seen));
    ok('and they move', r.move.share > 0.03, pct(r.move));
    ok('drops throw up little crowns where they land', r.crowns.on && r.crowns.share > 0.0003, pct(r.crowns));   // small ones: a large one looks drawn
    ok('ten seconds after the rain the water is calm', r.calm > 3 && r.calm <= 10.5, `${r.calm.toFixed(1)} s after the last drop`);
    ok('and then nothing is drawn for it any more', r.off);
    ok('a dry day: puddles there are, rings there are none', r.clear === 0 && !r.clearOn && r.stands);
    ok('the same in the wood and on the rocks', r.wood.drops > 0.9 && r.wood.pool && r.rocks.drops > 0.9 && r.rocks.pool, JSON.stringify([r.wood, r.rocks]));
  }

  /* -------------------------------------------------------------- who steps in it */
  if (part('steps')) {
    console.log('\n== who steps into one, and who steps beside it ==');
    const r = await page.evaluate(() => {
      const T = window.__T, E = window.__EMEEM__, S = E.state, out = {};
      T.begin(-6, -352, 'rain');
      const lanes = { wet: T.lane(-6, -358, true, 4), dry: T.lane(-2, -356, false, 4) };
      out.lanes = lanes; if (!lanes.wet || !lanes.dry) return out;
      for (const on of ['wet', 'dry']) {
        const at = lanes[on], o = out[on] = {};
        // The hand, over four metres of it.
        T.put(at); T.mark(); T.key('KeyW', true); T.step(60, () => S.player.pos.z > at.z - 3.6); T.key('KeyW', false); o.hand = T.since();
        // Down from a jump, on the spot.
        T.put({ x: at.x, z: at.z - 2 }); T.step(20); T.mark(); T.key('Space', true); T.step(2); T.key('Space', false); let air = false;
        T.step(90, () => { S.player.pos.x = at.x; S.player.pos.z = at.z - 2; if (!S.player.grounded) air = true; return !(air && S.player.grounded); }); T.step(2); o.land = { ...T.since(), air };
        // The Protector walks it.
        T.put({ x: at.x + 9, z: at.z + 3 }); let z = at.z; T.mark();
        const keep = T.him; T.him = (m) => { z -= 5 / 60; m.pos.set(at.x, 0, z); m.vel.set(0, 0, -5); m.yaw = 0; }; T.step(40, () => z > at.z - 3.4); T.him = keep; o.him = T.since();
        // One of the three who live here takes a walk.
        T.step(40); T.mark(); E.friends.put({ kid: { x: at.x, z: at.z - 0.5, h: Math.PI } }); const f = E.friends.people.kid; let w = 0;
        T.step(70, (i) => { const k = at.z - 0.5 - i * 0.045; f.update(0); for (const q of f.foot) if (q.s > 0 === (Math.floor(i / 9) % 2 === 0)) { q.air = i % 9 < 8; if (!q.air) { q.fx = q.x; q.fz = q.z + 0.4; q.x = at.x; q.z = k; q.gy = 0; w++; } } T.W.update(1 / 60, S, E.engine.look, E.world.water.uniforms.uTime ? E.world.water.uniforms.uTime.value : 1); return k > at.z - 3.4; });
        o.friend = { ...T.since(), w };
      }
      // The car. It needs a longer way than any dry place has, so beside water it is held to one spot.
      for (const on of ['wet', 'dry']) {
        const at = lanes[on]; T.begin(-6, -352, 'rain', 'day', 20); T.put(at);
        E.cars.still = true; E.cars.scan(); const i = E.cars.pool.findIndex((q) => q.key); E.cars.place(i, at.x, at.z - 1.5, 0); T.step(4);
        const c = E.cars.pool[i]; T.mark();
        T.step(30, (k) => { E.cars.setSpeed(12); if (on === 'dry') { c.sx = at.x; c.sz = at.z - 1 - (k % 10) * 0.1; c.x = c.sx; c.z = c.sz; S.player.pos.x = c.sx; S.player.pos.z = c.sz; } });
        out[on].car = { ...T.since(), driving: c.mode, speed: c.v }; E.cars.still = false;
      }
      return out;
    });
    ok('there is a puddle and a dry place to try', !!(r.lanes.wet && r.lanes.dry), JSON.stringify(r.lanes));
    if (r.wet && r.dry) {
      const say = (o, k) => `${o[k][k]} times, ${o[k].cards} cards${o[k].who && o[k].who !== k ? ` (by ${o[k].who})` : ''}`;
      for (const [k, name] of [['hand', 'a palm'], ['land', 'a landing'], ['him', 'his foot'], ['friend', 'a walker\'s shoe'], ['car', 'the car']]) {
        ok(`${name} splashes in a puddle, and leaves rings or tracks`, r.wet[k][k] > 0 && r.wet[k].cards > 3 && (r.wet[k].rings > 0 || r.wet[k].tracks > 1), say(r.wet, k));
        if (k === 'car') ok('the car: no sheet of water but out of the water', r.wet.car.sheets > 10 && r.wet.car.sheetsBeside === 0 && r.dry.car.sheets === 0, `${r.wet.car.sheets} sheets, ${r.wet.car.sheetsBeside} beside it, ${r.dry.car.sheets} on dry ground ${JSON.stringify(r.wet.car.spots)}`);
        else ok(`${name}: nothing flies but out of the water`, r.wet[k].beside === 0 && r.dry[k].beside === 0, `${r.wet[k].beside} cards beside it, and ${r.dry[k].beside} ${JSON.stringify(r.dry[k].spots)}`);
        ok(`${name} on dry ground: none`, r.dry[k][k] === 0, say(r.dry, k));
      }
      ok('he throws up more than anybody on foot', r.wet.him.cards / r.wet.him.him > 1.5 * r.wet.hand.cards / r.wet.hand.hand, `${(r.wet.him.cards / r.wet.him.him).toFixed(0)} cards a step, the hand ${(r.wet.hand.cards / r.wet.hand.hand).toFixed(0)}`);
      ok('off wet asphalt with no puddle the tyres raise a low mist', r.dry.car.mist > 0, `${r.dry.car.mist} times`);
    }

    const s = await page.evaluate(() => {
      const T = window.__T, E = window.__EMEEM__, S = E.state, out = {};
      // The lake has its own.
      T.begin(4, -236, 'rain'); T.mark(); T.key('KeyW', true); T.step(75); T.key('KeyW', false); out.lake = { ...T.since(), wet: E.world.waterAt(S.player.pos.x, S.player.pos.z), at: S.player.pos.z };
      // Snow all over the street.
      T.begin(-6, -352, 'snow'); let pools = 0; for (let x = -14; x < 14; x += 0.5) for (let z = -384; z < -345; z += 0.5) if (T.W.standsAt(x, z) > 0) pools++;
      T.mark(); T.key('KeyW', true); T.step(60); T.key('KeyW', false); out.snow = { ...T.since(), pools, drops: T.W.splash.uniforms.uDrops.value, on: T.W.mesh.visible };
      return out;
    });
    ok('the lake is left to the lake', s.lake.cards === 0 && s.lake.wet > 0, `${s.lake.cards} cards, ${s.lake.wet.toFixed(2)} m of water at z ${s.lake.at.toFixed(0)}`);
    ok('in the snow: no puddle, no ring, no splash', s.snow.cards === 0 && s.snow.pools === 0 && s.snow.drops === 0 && !s.snow.on, JSON.stringify({ cards: s.snow.cards, pools: s.snow.pools }));
    const ice = await page.evaluate(async () => {
      const T = window.__T, E = window.__EMEEM__; T.begin(-6, -352, 'seasons', 'day', 30);
      let n = 0, bad = 0, cold = 0;
      for (let z = 0; z > -3400; z -= 7) for (let x = -20; x <= 20; x += 5) { n++; const frozen = E.world.iceAt ? E.world.iceAt(x, z) > 0 : false; if (frozen) cold++; if (frozen && T.W.standsAt(x, z) > 0) bad++; }
      return { n, bad, cold };
    });
    ok('nor on ice', ice.bad === 0 && ice.cold > 0, `${ice.cold} icy places of ${ice.n}, water on ${ice.bad}`);
  }

  /* ------------------------------------------------------------- what it keeps */
  if (part('keep')) {
    console.log('\n== one pool, made once ==');
    const r = await page.evaluate(() => {
      const T = window.__T, E = window.__EMEEM__, S = E.state, g = T.W.mesh.geometry, R = E.engine.renderer, out = {};
      T.begin(-6, -352, 'rain'); T.drawn(2);
      const at = T.lane(-6, -358, true, 4), d = g.attributes.aA.data, arr = d.array, len = arr.length;
      let most = 0; T.him = (m, p) => { m.pos.set(at.x, 0, at.z - 2 - Math.sin(S.time * 3)); m.vel.set(0, 0, -6); };
      T.step(900, (i) => { S.player.pos.x = at.x; S.player.pos.z = at.z - (i % 60) * 0.06; S.player.vel.z = -6; most = Math.max(most, g.instanceCount); });
      out.pool = { same: g.attributes.aA.data === d && d.array === arr && arr.length === len, most, room: len / 12, thrown: T.W.info().thrown };
      // By itself, so that nothing else's rubbish is laid at its door.
      const look = E.engine.look, L = { ...look, rain: 1, wet: 1 }, mem = () => performance.memory.usedJSHeapSize;
      // A number with a fraction that goes from one function to another is put in a box of some twelve bytes by the
      // browser, and no care in the world prevents that. Objects, lists and closures are another matter. So: in a frame
      // in which nobody steps there is room for three such boxes (the time and the clock are two), and a step, which asks
      // some fifty times where the water ends, may leave four kilobytes of them. And when it is swept, nothing stays.
      const ride = (n, go, extra) => { let t = 500; const c = T.W.count, k = c.hand + c.him; for (let i = 0; i < n; i++) { t += 1 / 60; S.player.pos.z = at.z - (go ? (i % 60) * 0.06 : 0); S.player.pos.x = at.x; S.player.vel.set(0, 0, go ? -6 : 0); S.monster.pos.set(at.x, 0, at.z - 1); S.monster.vel.set(0, 0, go ? -5 : 0); S.monster.gait = go ? i * 0.3 : 0; T.W.update(1 / 60, S, L, t); if (extra) window.__sink = [i, 1, 2, 3]; } return c.hand + c.him - k; };
      out.gc = !!window.gc; if (out.gc) {
        // Every time it is given something else to do the browser builds the code anew, and while it does so every number
        // is in a box: that is the browser's rubbish. So nine rounds of each, and the middle one of the last five counts.
        // What is made in every frame is made in the last rounds too, and the third kind, with one small array thrown
        // away in each frame, shows that it would be seen.
        const rounds = (go, extra) => { const all = []; let steps = 0; for (let k = 0; k < 9; k++) { window.gc(); const a = mem(); steps = ride(6000, go, extra); all.push((mem() - a) / 6000); } return { all: all.map((v) => +v.toFixed(0)), steps, it: all.slice(4).sort((a, b) => a - b)[2] }; };
        ride(6000, true); const still = rounds(false), control = rounds(false, true), going = rounds(true);
        out.still = still.it; out.control = control.it; out.rounds = [still.all, control.all]; out.steps = going.steps; out.aStep = (going.it - still.it) * 6000 / Math.max(1, going.steps);
        window.gc(); const a = mem(); for (let k = 0; k < 4; k++) ride(6000, true); window.gc(); out.left = (mem() - a) / 24000;
      }
      const count = () => ({ g: R.info.memory.geometries, t: R.info.memory.textures, p: R.info.programs.length });
      const again = () => { T.begin(-6, -352, 'rain', 'day', 6); T.drawn(1); };
      again(); again(); out.before = count(); for (let i = 0; i < 20; i++) again(); out.after = count();
      return out;
    });
    ok('the pool never grows', r.pool.same && r.pool.most <= r.pool.room && r.pool.thrown > r.pool.room / 4, `${r.pool.room} cards, ${r.pool.thrown} thrown in half a minute`);
    ok('a frame in which nobody steps allocates nothing but a number or two', r.gc && r.still < 40 && r.control > r.still + 16, `${(r.still || 0).toFixed(1)} bytes; with one small array a frame it would be ${(r.control || 0).toFixed(1)}. Round by round ${JSON.stringify(r.rounds)}`);
    ok('a step allocates no objects, only numbers', r.gc && r.steps > 100 && r.aStep < 4096, `${Math.round(r.aStep || 0)} bytes a step, ${r.steps} steps`);
    ok('and none of it stays', r.gc && r.left < 4, `${(r.left || 0).toFixed(2)} bytes a frame after 24000`);
    ok('twenty new runs leave nothing behind', r.after.g <= r.before.g && r.after.t <= r.before.t && r.after.p <= r.before.p, JSON.stringify([r.before, r.after]));
  }
  await page.close();
}

/* ----------------------------------------------------------------- what it costs */
if (part('cost')) {
  console.log('\n== what it costs ==');
  for (const q of arg('--q') ? arg('--q').split(',').map(Number) : [0, 1, 2, 3, 4]) {
    const page = await open(`q=${q}&post=0`);
    const r = await page.evaluate(() => {
      const T = window.__T, E = window.__EMEEM__, R = E.engine.renderer, S = E.state; T.begin(-6, -352, 'rain'); const at = T.lane(-6, -358, true, 4);
      // Sweets lie somewhere else every time, and a hand that reaches for one is off the water. So hold it up, and then down.
      let hold = 1; Object.defineProperty(S.player, 'reach', { configurable: true, get: () => hold, set() {} });
      T.put(at); T.key('KeyW', true); T.step(12); const up = T.W.info().hand; hold = 0; T.put(at); T.step(12); T.drawn(1);
      const m = T.W.mesh, auto = R.info.autoReset, one = () => { R.info.autoReset = false; R.info.reset(); const a = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.setRenderTarget(null); R.render(E.engine.scene, E.engine.camera); R.shadowMap.autoUpdate = a; const o = { c: R.info.render.calls, t: R.info.render.triangles }; R.info.autoReset = auto; return o; };
      const on = m.visible, a = one(); m.visible = false; const b = one(); m.visible = on;
      const m0 = T.W.mesh, say = T.W.splash.uniforms.uSay, holes = () => { const p = T.shot(); let n = 0; for (let i = 3; i < p.w * Math.round(p.h * 0.6) * 4; i += 4) if (p.b[i] < 250) n++; return n / (p.w * p.h * 0.6); };
      // Once as it is, and once with the upscaler's mark on a screen that has none: then there must be some, or this finds nothing.
      const none = holes(), was = say.value; say.value = 1; const some = holes(); say.value = was;
      // Cut-out leaves and grass have a few along their edges, and had them before. So: the same moment without the water's doings.
      const U = T.W.splash.uniforms, d = U.uDrops.value, n = U.uRingN.value, seen = m0.visible; U.uDrops.value = 0; U.uRingN.value = 0; m0.visible = false; const bare = holes(); U.uDrops.value = d; U.uRingN.value = n; m0.visible = seen;
      return { level: E.engine.level, holes: none - bare, bare, proof: some, on, calls: a.c - b.c, tris: a.t - b.t, all: a, up, hand: T.W.info().hand, drops: T.W.splash.uniforms.uDrops.value };
    });
    const roomy = q > 2;
    ok(`?q=${q}: at most ${roomy ? 4 : 3} draw calls and ${roomy ? '12,000' : '6,000'} triangles more`, r.on && r.calls >= 1 && r.calls <= (roomy ? 4 : 3) && r.tris <= (roomy ? 12000 : 6000), `+${r.calls} and +${r.tris}, of ${r.all.c} and ${r.all.t}`);
    ok(`?q=${q}: the water is no hole in the picture, through which the page is seen`, Math.abs(r.holes) < 0.0002 && r.proof > 0.02, `${(r.holes * 100).toFixed(3)}% of the lower picture more than without it (leaves and grass have ${(r.bare * 100).toFixed(2)}%), and ${(r.proof * 100).toFixed(1)}% if it were marked for an upscaler there`);
    ok(`?q=${q}: rings and splashes are there, and none under a hand that is up in the air`, r.hand > 0 && r.drops > 0.9 && r.up === 0, `${r.hand} steps, ${r.up} in the air`);
    await page.close();
  }
}

/* ------------------------------------------------------------- the owner's thirteen */
if (part('thirteen')) {
  console.log('\n== the thirteen points: taken away, the picture changes ==');
  const page = await open('q=2&post=0');
  const r = await page.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, R = E.engine.renderer, out = {};
    const splash = T.W.mesh.material; let street = null;
    E.engine.scene.traverse((o) => { const m = o.material; if (!street && m && !Array.isArray(m) && m.userData && m.userData.snow && m.onBeforeCompile) street = m; });
    out.street = !!street;
    /** The same moment with a few lines of the ground's shader changed. */
    const ground = (cuts) => {
      // Its own words, without what engine/atmosphere.js hangs round them: hooked twice, that calls itself.
      const was = street[Object.getOwnPropertySymbols(street).find((k) => k.description === 'inner')], key = street.customProgramCacheKey; let gone = '';
      street.onBeforeCompile = function (s, r) { was.call(this, s, r); for (const [a, b] of cuts) { const e = new RegExp(a, 'g'); if (!e.test(s.fragmentShader)) gone = a; s.fragmentShader = s.fragmentShader.replace(e, b); } };
      street.customProgramCacheKey = () => 'cut ' + JSON.stringify(cuts); street.needsUpdate = true;
      const p = T.shot(); street.onBeforeCompile = was; street.customProgramCacheKey = key; street.needsUpdate = true;
      return gone ? { gone } : p;
    };
    const drops = (cuts) => { const was = splash.fragmentShader; let s = was; for (const [a, b] of cuts) { const e = new RegExp(a); if (!e.test(s)) return { gone: a }; s = s.replace(e, b); } splash.fragmentShader = s; splash.needsUpdate = true; const p = T.shot(); splash.fragmentShader = was; splash.needsUpdate = true; return p; };
    const test = (name, p) => { const a = T.shot(); out[name] = p.gone ? p : T.diff(a, p); };
    const big = () => { const p = S.player.pos, at = { x: p.x + 0.4, z: p.z - 1.6 }; for (let i = 0; i < 26; i++) { const a = i * 0.9, c = Math.cos(a), s = Math.sin(a); T.W.splash.add(i % 2 ? 1 : 0, at.x + c * 0.3, 0.02, at.z + s * 0.3, c * 1.4, 2.6, s * 1.4, 0.7, i % 2 ? 0.7 : 0.10); } for (let i = 0; i < 5; i++) T.W.splash.add(2, at.x, 0.3, at.z, 0, 0.5, 0, 1.4, 0.6); T.drawn(5); };
    T.begin(-6, -352, 'rain', 'dusk'); T.drawn(2);
    const same = T.diff(T.shot(), T.shot()); out.same = same;
    test('1', ground([['vec4 puddleFace\\( vec2 p, float stand, float foot \\) \\{', 'vec4 puddleFace( vec2 p, float stand, float foot ) { return vec4( 0.0 );']]));
    test('2', ground([['gBump\\.xy \\+= vec2\\( - gFace\\.x, gFace\\.y \\) \\* gPool\\.x;', ''], ['vec3 n = normalize\\( vec3\\( - gFace\\.x, 1\\.0, - gFace\\.y \\) \\);', 'vec3 n = vec3( 0.0, 1.0, 0.0 );']]));
    test('3', ground([['return vec4\\( s, hole, clamp\\( lost, 0\\.0, 1\\.0 \\) \\);', 'return vec4( s, hole, 0.0 );']]));
    test('5', ground([['see \\+= skyAt\\( normalize\\( rd \\)[^;]*;', '']]));
    test('7', ground([['mi = mix\\( mi, mirrorRay\\([^;]*;', 'mi = vec4( 0.0 );']]));
    big();
    { const a = T.shot(); T.W.mesh.visible = false; const b = T.shot(); T.W.mesh.visible = true; out['9'] = T.diff(a, b); }
    test('5b', drops([['vec3 off = mix\\([^;]*;', 'vec3 off = vec3( 0.0 );'], ['vec3 thru = mix\\([^;]*;', 'vec3 thru = vec3( 0.0 );']]));
    { // A real lamp, one of the street's own, a few metres behind the splash.
      const U = T.W.splash.uniforms; T.begin(-6, -366, 'rain', 'night'); T.drawn(2); const near = [...U.uLamps.value]; out.lampAt = near.slice(0, 4);
      if (near[3] > 0) { S.player.pos.x = near[0] - 0.8; S.player.pos.z = near[2] + 6; S.player.vel.set(0, 0, 0); T.step(20); }

      T.drawn(2); big(); const keep = [...U.uLamps.value]; out.lamps = keep.filter((v, i) => i % 4 === 3 && v > 0).length;
      const l = T.shot(), dark = drops([['vLamp\\.rgb \\* \\( shine \\* 3\\.0 \\+ glow \\* 0\\.45 \\)', 'vec3( 0.0 )']]), dull = drops([['vLamp\\.rgb \\* 0\\.30', 'vec3( 0.0 )']]);
      out['8'] = dark.gone ? dark : T.diff(l, dark); out['10'] = dull.gone ? dull : T.diff(l, dull); }
    { // Lit windows in the water, at a shop that is open at night. First which pixels are a puddle with a house in it,
      // then what they look like, as it is and with the sky of the wet ground left in, as it was up to 3.8.0.
      T.begin(7, -1885, 'rain', 'night'); T.drawn(3);
      const line = 'gl_FragColor\\.rgb = sqrt\\( mix\\( gl_FragColor\\.rgb \\* gl_FragColor\\.rgb, see \\* see, amt \\* have \\) \\);';
      const where = ground([[line, 'gl_FragColor.rgb = vec3( deep * mi.a );'], ['#include <fog_fragment>', '']]);
      const look = (p) => { if (p.gone || where.gone) return { gone: p.gone || where.gone }; const px = [], end = p.w * Math.round(p.h * 0.6) * 4; for (let i = 0; i < end; i += 4) if (where.b[i] > 215 && Math.abs(where.b[i] - where.b[i + 2]) < 3) px.push([p.b[i], p.b[i + 1], p.b[i + 2]]);
        px.sort((a, b) => a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11 - b[0] * 0.3 - b[1] * 0.59 - b[2] * 0.11); const mean = (q) => [0, 1, 2].map((k) => Math.round(q.reduce((v, c) => v + c[k], 0) / Math.max(1, q.length)));
        return { n: px.length / (end / 4), lit: mean(px.slice(Math.floor(px.length * 0.95))), dark: mean(px.slice(0, Math.floor(px.length / 2))) }; };
      out.lamplight = { now: look(T.shot()), was: look(ground([['gl_FragColor\\.rgb \\*= 1\\.0 - 0\\.7 \\* deep \\* mi\\.a;', '']])) }; }
    out.colour = [];
    for (const [time, z] of [['day', -352], ['dusk', -352], ['night', -366]]) {
      T.begin(-6, z, 'rain', time); T.drawn(2); big(); const p = T.shot(); let burnt = 0, neon = 0, n = 0; const end = p.w * Math.round(p.h * 0.5) * 4;
      for (let i = 0; i < end; i += 4) { const [r, g, b] = [p.b[i], p.b[i + 1], p.b[i + 2]]; n++; if (r > 250 && g > 250 && b > 250) burnt++; if (Math.max(r, g, b) > 200 && Math.max(r, g, b) - Math.min(r, g, b) > 170) neon++; }
      out.colour.push({ time, burnt: burnt / n, neon: neon / n });
    }
    return out;
  });
  const seen = (k, name, least = 0.0008) => { const d = r[k]; ok(name, !!d && !d.gone && d.share * d.by > least * 10 && d.share > r.same.share * 2, !d ? 'not measured' : d.gone ? `the shader has no such line any more: ${d.gone}` : pct(d)); };
  ok('the same moment twice is the same picture', r.same.share < 0.01, pct(r.same));
  seen('1', '1 procedural noise: rings, gusts and the ragged hole of a foot');
  seen('2', '2 normal map: the slope of the water bends what it mirrors');
  seen('3', '3 roughness: rough where the rings are finer than a pixel', 0.0002);
  seen('5', '5 HDRI sky: what nothing stands over mirrors the sky of the place');
  seen('5b', '5 and so do the drops in the air', 0.0002);
  seen('7', '7 planar reflection: houses and lamps stand on their heads in it');
  { const { now, was } = r.lamplight, say = (v) => v.gone || `windows ${v.lit}, walls ${v.dark}`, warm = (v) => !v.gone && v.lit[0] > v.lit[2], dark = (v) => !v.gone && v.dark[2] < 50;
    ok('7 and at night lit windows are warm in it', now.n > 0.01 && warm(now) && now.lit[0] / now.lit[2] > (was.lit[0] / was.lit[2]) * 1.1, `${say(now)}; with the sky left in ${say(was)}`);
    ok('7 and a dark house is dark in it', dark(now) && !dark(was), `on ${((now.n || 0) * 100).toFixed(1)}% of the picture`);
    ok('7 and nothing in it is brighter than before', !now.gone && !was.gone && now.lit.every((v, k) => v <= was.lit[k] + 1)); }
  ok('a lamp of the street stands near', r.lamps > 0, `${r.lamps} of them, the nearest at ${(r.lampAt || []).map((v) => v.toFixed(1))}`);
  seen('8', '8 subsurface: a lamp behind a splash shines through the water', 0.0002);
  seen('10', '10 volumetric light: and it lights the mist that hangs there', 0.0002);
  seen('9', '9 particles: sheets, beads and mist');
  ok('11 colour grade: nothing burnt out and nothing neon', r.colour.every((c) => c.burnt < 0.004 && c.neon < 0.004), r.colour.map((c) => `${c.time} ${(c.burnt * 100).toFixed(2)}% and ${(c.neon * 100).toFixed(2)}%`).join(', '));
  // A shader that will not build says nothing in this game: what it should have drawn is simply not there.
  const built = await page.evaluate(() => { const R = window.__EMEEM__.engine.renderer, gl = R.getContext(), bad = []; for (const p of R.info.programs) if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) bad.push(`${p.name}: ${(gl.getShaderInfoLog(p.fragmentShader) || gl.getProgramInfoLog(p.program) || '').slice(0, 160)}`); return { all: R.info.programs.length, bad }; });
  ok('every shader was built', built.all > 20 && !built.bad.length, built.bad.length ? built.bad.join(' | ') : `${built.all} of them`);
  await page.close();

  const lens = await open('q=2');
  const u = await lens.evaluate(() => {
    const T = window.__T, E = window.__EMEEM__, S = E.state, R = E.engine.renderer, THREE = E.ctx.THREE, P = E.engine.lens && E.engine.lens.post, out = { up: !!(E.engine.lens && E.engine.lens.up && P) };
    if (!out.up) return out;
    T.begin(-6, -352, 'rain'); T.drawn(10);
    // post.js tells whatever it draws last how large the finished picture is.
    const far = T.W.splash.uniforms.uFar.value, set = far.set; let late = 0; far.set = function (x, y, z) { if (z === 1) late++; return set.call(this, x, y, z); };
    T.drawn(3); out.late = late; far.set = set; out.back = T.W.mesh.visible;
    // The rings on their own: the best picture there is of this very moment, and how like it is
    // what came out of several frames, with the ground's word for "this is water on the move" and without.
    Object.assign(P.on, { ao: false, air: false, glow: false, grade: false, film: false, sharpen: false });
    let street = null; E.engine.scene.traverse((o) => { const m = o.material; if (!street && m && !Array.isArray(m) && m.userData && m.userData.snow) street = m; });
    const sym = Object.getOwnPropertySymbols(street).find((k) => k.description === 'inner'), was = street[sym], key = street.customProgramCacheKey;
    const mark = (on) => {
      if (on) { street.onBeforeCompile = was; street.customProgramCacheKey = key; } else {
        street.onBeforeCompile = function (s, r) { was.call(this, s, r); const a = 'uTrackN > 0 ) ) gl_FragColor.a = 0.0;'; out.cut = s.fragmentShader.includes(a); s.fragmentShader = s.fragmentShader.replace(a, 'uTrackN > 0 ) ) { }'); };
        street.customProgramCacheKey = () => 'no mark';
      }
      street.needsUpdate = true;
    };
    const best = () => {
      const w = R.domElement.width, h = R.domElement.height, k = 2, t = new THREE.WebGLRenderTarget(w * k, h * k, { colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' }); t.isXRRenderTarget = true;
      const v = T.W.mesh.visible, rain = []; E.engine.scene.traverse((o) => { if (o.name === 'weather' && o.visible) { rain.push(o); o.visible = false; } }); T.W.mesh.visible = false;
      R.setRenderTarget(t); R.render(E.engine.scene, E.engine.camera); const b = new Uint8Array(w * k * h * k * 4); R.readRenderTargetPixels(t, 0, 0, w * k, h * k, b); R.setRenderTarget(null); t.dispose();
      T.W.mesh.visible = v; for (const o of rain) o.visible = true;
      const o = new Float32Array(w * h * 4); for (let y = 0; y < h * k; y++) for (let x = 0; x < w * k; x++) { const i = (y * w * k + x) * 4, j = (((y / k) | 0) * w + ((x / k) | 0)) * 4; for (let c = 0; c < 3; c++) o[j + c] += b[i + c] / (k * k); }
      return { w, h, b: o };
    };
    const like = (a, r) => { let e = 0, n = 0; for (let y = 8; y < a.h * 0.42; y++) for (let x = 20; x < a.w * 0.62; x++) { const i = (y * a.w + x) * 4, d = (a.b[i] - r.b[i]) * 0.299 + (a.b[i + 1] - r.b[i + 1]) * 0.587 + (a.b[i + 2] - r.b[i + 2]) * 0.114; e += d * d; n++; } return 10 * Math.log10(65025 / (e / n)); };
    const one = (on) => { mark(on); T.drawn(10); T.W.mesh.visible = false; let sh = null; E.engine.scene.traverse((o) => { if (o.name === 'weather' && o.visible) sh = o; }); if (sh) sh.visible = false; const a = T.shot(), b = best(); if (sh) sh.visible = true; T.W.mesh.visible = true; return like(a, b); };
    out.withMark = []; out.without = []; for (let i = 0; i < 2; i++) { out.withMark.push(+one(true).toFixed(2)); out.without.push(+one(false).toFixed(2)); } mark(true);
    return out;
  });
  ok('12 drops are drawn onto the finished picture, as fine as the screen', u.up && u.late > 0 && u.back, `${u.late} times in 3 frames`);
  const mean = (a) => (a || [0]).reduce((x, y) => x + y, 0) / (a || [0]).length;
  ok('13 upscaler: the rings tell it that they move, and it follows them better for it', u.cut && mean(u.withMark) > mean(u.without), `${mean(u.withMark).toFixed(1)} dB like the best picture there is, ${mean(u.without).toFixed(1)} dB without`);
  await lens.close();
}

ok('no errors on any page', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}` : '\nall passed');
process.exit(fails.length ? 1 : 0);
