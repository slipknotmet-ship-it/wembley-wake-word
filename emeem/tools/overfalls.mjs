/**
 * overfalls.mjs - going over the falls, from the edge of the lake to your feet on the sand.
 *
 * Run like the others, with --url. It plays on a clock it holds itself, so every
 * one of these is the same on a fast machine and a slow one.
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const URL = arg('--url', 'http://127.0.0.1:4173/');
const PINNED = '/opt/pw-browsers/chromium';
let fails = 0;
const ok = (name, pass, note = '') => { console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${note ? ' -- ' + note : ''}`); if (!pass) fails++; };
const errors = [];
const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 422, height: 195 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.addInitScript(() => {
  let q = [];
  window.__held = null;
  window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; };
});
await page.goto(URL + (URL.includes('?') ? '&' : '?') + 'q=1', { waitUntil: 'load', timeout: 180000 });
await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 400000, polling: 100 });
await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, W = E.ctx.world, draw = E.engine.render;
  let now = performance.now() + 1e6;
  const T = window.__T = {
    DT: 1 / 30,
    draw: false,
    step() { E.engine.render = T.draw ? draw : () => {}; now += T.DT * 1000; window.__held(now); E.engine.render = draw; },
    calm() { S.monster.pos.set(S.player.pos.x + 20, 0, S.player.pos.z + 130); },
    /** At the edge of the first lake at x, in a boat or not, pointing `yaw`. */
    edge(x, boat) {
      S.env.time = 'day'; S.env.weather = 'clear';
      S.spawn.x = 0; S.spawn.z = -236; E.startRun(); S.spawn.x = S.spawn.z = 0; T.calm(); T.step();
      if (boat) {
        const m = E.boats.debug().boats[1];
        S.player.pos.set(m.x, 0, m.z);
        for (let i = 0; i < 20 && !E.boats.riding(); i++) { T.calm(); T.step(); }
        E.boats.placeRider(x, -305);
      } else S.player.pos.set(x, 0, -307);
    },
    /** On until it begins. */
    over(ix = 0) { let i = 0; for (; i < 300 && !E.falls.active(); i++) { T.calm(); S.input.z = 1; S.input.x = ix; T.step(); } S.input.z = S.input.x = 0; return E.falls.active(); },
    /** Until `mode`, or for good. Calls `each` after every frame. */
    until(mode, each) { let i = 0; for (; i < 900 && E.falls.active() && E.falls.debug().mode !== mode; i++) { T.step(); if (each) each(); } return i * T.DT; },
    biome: (x, z) => W.biomeNameAt(x, z),
    hits(x0, y0, z0, x1, y1, z1) { return W.queryAABB({ x: x0, y: y0, z: z0 }, { x: x1, y: y1, z: z1 }, []).length; },
  };
});
const part = (name) => console.log(`\n== ${name} ==`);

part('over the edge in the boat');
const a = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, T = window.__T, W = E.ctx.world, out = {}, THREE = E.ctx.THREE;
  let gotOut = 0, sank = 0; const un = (e) => { gotOut++; if (e.swamped) sank++; }; E.bus.on('unboard', un);
  T.edge(3, true); out.aboard = E.boats.riding();
  out.fell = T.over(); out.inBoat = E.falls.debug().inBoat; out.gotOut = gotOut; out.sank = sank;
  out.ours = E.boats.riding(); out.left = E.boats.group.children.filter((m) => m.visible).length;
  // All the way down: no world, and a hand that is where the seat is.
  const wreck = E.falls.wreck.group, hand = E.engine.scene.getObjectByName('player'), q = new THREE.Quaternion();
  out.world = 0; out.apart = 0; out.steep = 1; out.low = 9; out.pieces = 99;
  const fallT = T.until('crash', () => {
    if (E.falls.debug().mode !== 'falling') return;
    if (W.group.visible) out.world++;
    const bow = wreck.children[0], stern = wreck.children[1];
    const mid = bow.position.clone().add(stern.position).multiplyScalar(0.5);
    out.apart = Math.max(out.apart, mid.distanceTo(hand.position));
    q.copy(bow.quaternion); out.steep = Math.min(out.steep, new THREE.Vector3(0, 1, 0).applyQuaternion(q).y);
    out.low = Math.min(out.low, hand.position.y); out.pieces = Math.min(out.pieces, E.falls.debug().wreck.pieces);
  });
  let whole = 0, broken = 0, hitAt = -1, k = 0;
  const crashT = T.until('ashore', () => { const d = E.falls.debug(); if (d.mode !== 'crash') return; k += T.DT; if (W.group.visible) out.world++; if (d.hit) { if (hitAt < 0) hitAt = k; broken = Math.max(broken, d.wreck.pieces); } else whole = Math.max(whole, d.wreck.pieces); });
  Object.assign(out, { whole, broken, hitAt, fallT, crashT });
  // On the sand.
  out.at = { x: S.player.pos.x, y: S.player.pos.y, z: S.player.pos.z }; out.ground = W.sampleGroundY(out.at.x, out.at.z);
  out.biome = T.biome(out.at.x, out.at.z); out.worldBack = W.group.visible; out.wreck = E.falls.debug().wreck;
  out.folk = E.friends.group.visible; out.him = S.monster.pos.z - S.player.pos.z;
  out.still = [S.time, S.score];
  const ashoreT = T.until('off'); out.ashoreT = ashoreT; out.stood = [S.time, S.score];
  out.phase = S.phase; out.grounded = S.player.grounded; out.cine = E.engine.isCinematic(); out.pose = E.falls.pose();
  out.veil = [...document.body.children].filter((e) => e.style.zIndex === '4' && e.style.display !== 'none').length;
  // The last staged frame and the first played one are seen from the same place.
  const was = E.engine.camera.position.clone(); T.calm(); T.step(); out.jump = was.distanceTo(E.engine.camera.position);
  let first = -1; for (let d = 2; d < 140 && first < 0; d += 2) if (T.biome(out.at.x, out.at.z - d) === 'city') first = d;
  out.city = first;
  return out;
});
ok('the boat goes with you', a.aboard && a.fell && a.inBoat && !a.ours, JSON.stringify({ aboard: a.aboard, fell: a.fell, inBoat: a.inBoat }));
ok('and is not also still floating at the edge', a.left === 2, `${a.left} of the three left on the lake`);
ok('it counts as crossing the lake, once, and not as sinking', a.gotOut === 1 && a.sank === 0, `${a.gotOut} times, ${a.sank} sunk`);
ok('nothing of the world is seen on the way down', a.world === 0, `${a.world} frames`);
ok('you stay in the boat all the way', a.apart < 1.0, `${a.apart.toFixed(2)} m from the seat at most`);
ok('and it goes down bow first', a.steep < 0.45, `up has come down to ${a.steep.toFixed(2)}`);
ok('it is whole until it hits, and then it is not', a.whole === 3 && a.broken === 12 && a.hitAt > 0.4 && a.hitAt < 0.9, `${a.whole} pieces, then ${a.broken}, ${a.hitAt.toFixed(2)} s into the shot`);
ok('you wake up on a beach', a.biome === 'beach' && a.worldBack, `${a.biome}, at z ${a.at.z.toFixed(0)}`);
ok('with the city at the end of it', a.city > 50 && a.city < 110, `${a.city} m ahead`);
ok('on the sand, not in it', Math.abs(a.at.y - a.ground) < 0.01, `${a.at.y.toFixed(2)} on ${a.ground.toFixed(2)}`);
ok('what is left of the boat is there', a.wreck.pieces >= 6 && a.wreck.solid, `${a.wreck.pieces} pieces`);
ok('nobody is standing there when you come round, and the Protector is not near', !a.folk && a.him > 25, `he is ${a.him.toFixed(0)} m off`);
// The frame that ends it is the first one of play, and counts.
ok('the clock and the score stand still till you are', a.stood[0] - a.still[0] < 0.04 && a.still[1] === a.stood[1], `${(a.stood[0] - a.still[0]).toFixed(3)} s`);
ok('then the run goes on', a.phase === 'playing' && a.grounded && !a.cine && !a.pose && a.veil === 0, JSON.stringify({ phase: a.phase, cine: a.cine, pose: !!a.pose, veil: a.veil }));
ok('with no jump in the picture', a.jump < 0.25, `${a.jump.toFixed(3)} m`);
ok('and it has not become a long wait', a.fallT + a.crashT + a.ashoreT < 11, `${(a.fallT + a.crashT + a.ashoreT).toFixed(1)} s`);

part('over the edge without one');
const b = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, T = window.__T, out = {};
  T.edge(-8, false); out.fell = T.over(); out.inBoat = E.falls.debug().inBoat; out.on = E.falls.wreck.group.visible;
  let seen = 0; T.until('ashore', () => { if (E.falls.wreck.group.visible) seen++; }); out.seen = seen;
  out.biome = T.biome(S.player.pos.x, S.player.pos.z); T.until('off'); out.wreck = E.falls.debug().wreck; out.phase = S.phase;
  return out;
});
ok('you go over just the same', b.fell && !b.inBoat && b.phase === 'playing' && b.biome === 'beach', JSON.stringify(b));
ok('and there is no boat in it anywhere', !b.on && b.seen === 0 && !b.wreck.on && !b.wreck.solid);

part('wherever you go over');
const c = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, T = window.__T, W = E.ctx.world, bad = [], out = { n: 0, both: 0, pieces: 99 };
  for (const x of [-108, -84, -61, -37, -19, -6, 11, 28, 46, 67, 88, 106]) {
    for (const yaw of [0, x < 0 ? 1 : -1]) {
      if (yaw && (out.n % 3)) { out.n++; continue; }
      T.edge(x, true); if (!T.over(yaw)) { bad.push([x, yaw, 'never fell']); continue; }
      T.until('ashore'); const p = S.player.pos, w = E.falls.debug().wreck, extras = W.extras.splice(0);      // the wood itself aside
      if (!E.falls.debug().inBoat) bad.push([x, yaw, 'no boat']);
      if (T.biome(p.x, p.z) !== 'beach') bad.push([x, yaw, T.biome(p.x, p.z)]);
      if (T.hits(p.x - 0.5, 0.05, p.z - 0.5, p.x + 0.5, 1.2, p.z + 0.5)) bad.push([x, yaw, 'in something']);
      for (const b of w.boxes) if (T.hits(b.x0, 0.1, b.z0, b.x1, 0.7, b.z1)) bad.push([x, yaw, 'the wreck is in something']);
      W.extras.push(...extras);
      if (T.hits(p.x - 0.5, 0.05, p.z - 0.5, p.x + 0.5, 1.2, p.z + 0.5)) bad.push([x, yaw, 'in the wreck']);
      if (Math.hypot(w.x - p.x) > 20) bad.push([x, yaw, 'far']);
      out.both += w.boxes.length === 2 ? 1 : 0; out.pieces = Math.min(out.pieces, w.pieces); out.n++;
      T.until('off'); if (S.phase !== 'playing') bad.push([x, yaw, S.phase]);
    }
  }
  out.bad = bad; return out;
});
ok('all along the edge, and crossing it at a slant', c.bad.length === 0, c.bad.length ? JSON.stringify(c.bad.slice(0, 6)) : `${c.n} places, ${c.pieces} pieces at the fewest`);

part('the wreck');
const d = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, T = window.__T, W = E.ctx.world, out = {};
  T.edge(3, true); T.over(); T.until('off');
  const before = W.extras.length, b = E.falls.debug().wreck.boxes[0], x = (b.x0 + b.x1) / 2;
  // Walk at it from the near side.
  S.player.pos.set(x, W.sampleGroundY(x, b.z1 + 2.2), b.z1 + 2.2); let inside = 0;
  for (let i = 0; i < 40; i++) { T.calm(); S.input.z = 1; T.step(); const p = S.player.pos; if (p.y < b.z1 && p.y < 0.4 && p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1) inside++; }
  S.input.z = 0; out.inside = inside; out.z = S.player.pos.z - b.z1;
  // And leave it behind.
  for (let i = 0; i < 12; i++) { S.player.pos.z -= 8; T.calm(); T.step(); }
  out.after = E.falls.debug().wreck; out.boxes = W.extras.length; out.before = before;
  out.stuck = W.extras.filter((e) => e.max.z > -645 && e.min.z < -625).length;
  return out;
});
ok('is solid', d.inside === 0, `${d.inside} frames inside it`);
ok('and is gone once it is far behind you', !d.after.on && !d.after.solid && d.stuck === 0, JSON.stringify({ on: d.after.on, stuck: d.stuck }));

part('cut short');
const e = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, T = window.__T, W = E.ctx.world, save = E.ctx.save.data, was = save.falls, bad = [];
  const clean = (why) => {
    const d = E.falls.debug(), veil = [...document.body.children].filter((e) => e.style.zIndex === '4' && e.style.display !== 'none').length;
    if (E.falls.active() || E.falls.pose() || veil || E.engine.isCinematic() || E.falls.group.visible || !W.group.visible || S.env.scene || S.player.boat) bad.push([why, { ...d, veil, scene: S.env.scene, boat: S.player.boat, world: W.group.visible }]);
  };
  save.falls = true;
  for (const mode of ['falling', 'crash', 'ashore']) {
    for (const boat of [true, false]) {
      T.edge(5, boat); T.over(); T.until(mode); for (let i = 0; i < 24; i++) T.step();
      E.falls.skip(); clean(`skip ${mode}`);
      if (S.phase !== 'playing' || T.biome(S.player.pos.x, S.player.pos.z) !== 'beach') bad.push([mode, S.phase]);
      if (boat !== E.falls.debug().wreck.solid) bad.push([mode, 'wreck', boat]);
      T.calm(); T.step();
      T.edge(5, boat); T.over(); T.until(mode); for (let i = 0; i < 24; i++) T.step();
      E.bus.emit('restart'); clean(`restart ${mode}`);
      const d = E.falls.debug(); if (d.wreck.on || d.wreck.solid || d.used || d.carried) bad.push([`restart ${mode}`, d]);
      T.calm(); T.step(); if (S.phase !== 'playing') bad.push([`restart ${mode}`, S.phase]);
    }
  }
  // The first time there is no cutting it short.
  save.falls = false; T.edge(5, true); T.over(); T.until('crash'); const no = E.falls.skip(); T.until('off');
  const out = { bad, no, seen: save.falls }; save.falls = was; return out;
});
ok('a tap or a new run at any moment leaves nothing behind', e.bad.length === 0, JSON.stringify(e.bad.slice(0, 3)));
ok('but not the first time you see it', e.no === false && e.seen === true);

part('what it counts for');
const f = await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, T = window.__T, out = {};
  T.edge(3, true); T.over(); const lip = E.falls.debug().lipZ; T.until('off');
  out.carried = E.falls.carried(); out.gap = lip - S.player.pos.z;
  // The level that is about this.
  E.campaign.start ? E.campaign.start('shore-6') : E.campaign.play('shore-6');
  T.calm(); T.step(); out.level = E.campaign.level && E.campaign.level.id;
  const m = E.boats.debug().boats[1]; S.player.pos.set(m.x, 0, m.z);
  for (let i = 0; i < 20 && !E.boats.riding(); i++) { T.calm(); T.step(); }
  E.boats.placeRider(4, -305); T.over(); T.until('off'); for (let i = 0; i < 5; i++) { T.calm(); T.step(); }
  out.phase = S.phase; out.status = E.campaign.status; E.campaign.leave();
  return out;
}).catch((err) => ({ error: String(err).slice(0, 300) }));
ok('falling is not running: the distance does not count', !f.error && Math.abs(f.carried - f.gap) < 0.5 && f.carried > 300, f.error || `${f.carried.toFixed(0)} m taken off`);
ok('the level about the falls is won by it', f.phase === 'won', JSON.stringify(f));
ok('no errors on the page', errors.length === 0, errors[0] || '');
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
