/**
 * EMEEM - every bug that was found by playing, kept found.
 *
 * Most of it runs the real code by hand inside the page, many steps to a frame,
 * so it does not care how slowly the machine draws.
 *
 * Usage: node tools/fixes.mjs [--url http://127.0.0.1:4199/?q=0]
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { createGovernor } from '../src/engine/quality.js';

const _u = process.argv.indexOf('--url');
const URL = (_u >= 0 && process.argv[_u + 1]) || 'http://127.0.0.1:4199/?q=0';
const PINNED = '/opt/pw-browsers/chromium';
let failed = 0;
const ok = (name, pass, note = '') => { if (!pass) failed++; console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${note ? ` -- ${note}` : ''}`); };

console.log('== the picture settles at a level that helps ==');
{
  const run = (ms) => { const seen = []; const g = createGovernor({ level: 2, pinned: false }, (l) => seen.push(l)); for (let i = 0; i < 3000; i++) g.sample(ms(g.level)); return { seen, at: g.level }; };
  const capped = run(() => 33.3);
  ok('a battery saver at 30 frames a second does not blur the game for good', capped.at === 2, capped.seen.join(' '));
  const slow = run((l) => [15, 22, 40][l]);
  ok('a phone that is really too slow still steps down', slow.at === 1, slow.seen.join(' '));
}

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 900, height: 420 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && /shader|webgl/i.test(m.text())) errors.push((m.text().match(/ERROR:.*/) || [m.text()])[0].slice(0, 160)); });
await page.goto(URL, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !!window.__EMEEM__, null, { timeout: 240000 });

console.log('== a keyboard is enough ==');
// Once for Play, which opens the level's briefing, and once to begin it.
await page.keyboard.press('Enter');
await page.waitForTimeout(1200);
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__EMEEM__.state.phase === 'playing', null, { timeout: 30000 }).catch(() => {});
ok('Enter starts the game', await page.evaluate(() => window.__EMEEM__.state.phase === 'playing'));

await page.evaluate(() => {
  const E = window.__EMEEM__;
  const S = E.state;
  const H = 1 / 120;
  window.T = {
    /** One step of the real physics, with the world streamed as the game does. */
    at(x, z, y = null) {
      S.phase = 'playing';
      E.world.primeAround(x, z, S.levelIndex);
      S.player.pos.set(x, y === null ? E.world.sampleGroundY(x, z) : y, z);
      S.player.vel.set(0, 0, 0); S.player.grounded = true; S.player.boat = 0;
      S.input.x = 0; S.input.z = 0; S.input.jump = false; S.input.jumpPressed = false;
    },
    hand(n) { for (let i = 0; i < n; i++) { E.player.fixedUpdate(H, E.ctx); if (i % 60 === 0) E.world.update(0.5, E.ctx); } },
    both(sec, stop) { for (let i = 0; i < sec * 120; i++) { E.player.fixedUpdate(H, E.ctx); E.monster.fixedUpdate(H, E.ctx); if (stop && stop()) return i / 120; } return -1; },
    level(i) { S.score = 0; E.ctx.addScore(E.CONFIG.levels[i].at ?? E.CONFIG.levels[i].score ?? [0, 5, 12, 22, 35, 50, 70, 95][i]); S.monster.scale = S.level.scale; S.monster.speed = S.level.speed; },
  };
});

console.log('== running straight ==');
const straight = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const out = { back: 0, worst: 0, short: 0, where: '' };
  for (let x = -14; x <= 14; x += 2) {
    window.T.at(x, -196); S.input.z = 1;
    let last = S.player.pos.z; let still = 0;
    for (let i = 0; i < 120 * 7; i++) {
      E.player.fixedUpdate(1 / 120, E.ctx);
      const step = S.player.pos.z - last; last = S.player.pos.z;
      if (step > 0.2) { out.back++; if (step > out.worst) { out.worst = +step.toFixed(2); out.where = `x ${x} z ${last.toFixed(0)}`; } }
      still = Math.abs(step) < 0.005 ? still + 1 : 0;
      if (still > 20) { S.input.jumpPressed = true; still = 0; }
    }
    const wall = E.world.queryAABB({ x: S.player.pos.x - 0.6, y: 1.55, z: S.player.pos.z - 1 }, { x: S.player.pos.x + 0.6, y: 2, z: S.player.pos.z }, []).length;   // a boulder is walked round
    if (S.player.pos.z > -228 && !wall) { out.short++; out.stop = { x: +S.player.pos.x.toFixed(2), y: +S.player.pos.y.toFixed(2), z: +S.player.pos.z.toFixed(2), wet: +S.player.wet.toFixed(2), hits: E.world.queryAABB({ x: S.player.pos.x - 0.6, y: 0.1, z: S.player.pos.z - 1 }, { x: S.player.pos.x + 0.6, y: 2, z: S.player.pos.z + 1 }, []).map((c) => [c.min.x, c.max.x, c.min.z, c.max.z, c.max.y].map((v) => +v.toFixed(2))) }; }
  }
  return out;
});
ok('nothing on the way to the lake throws the hand backwards', straight.back === 0, `${straight.back} times, worst ${straight.worst}m ${straight.where}`);
ok('and every line gets past the dunes', straight.short === 0, `${straight.short} of 15 did not ${JSON.stringify(straight.stop || '')}`);

const dunes = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const T3 = E.ctx.THREE;
  window.T.at(0, -224); S.monster.pos.set(60, 0, -200);
  E.world.refreshProps(); E.world.update(0.016, E.ctx); E.world.animate(0.016, S);
  E.engine.scene.updateMatrixWorld(true);
  let mesh = null; E.engine.scene.traverse((o) => { if (o.isInstancedMesh && /dune/.test(o.name) && o.count && (!mesh || o.count > mesh.count)) mesh = o; });
  if (!mesh) return { found: 0 };
  const ray = new T3.Raycaster(); const down = new T3.Vector3(0, -1, 0); let n = 0; let worst = 0; let tall = 0;
  mesh.boundingSphere = null;
  for (let x = -12; x <= 12; x += 1.5) for (let z = -250; z <= -210; z += 1.7) {
    ray.set(new T3.Vector3(x, 6, z), down);
    const h = ray.intersectObject(mesh)[0]; if (!h || h.point.y < 0.05) continue;
    const y = E.world.sampleGroundY(x, z); n++; worst = Math.max(worst, Math.abs(y - h.point.y)); tall = Math.max(tall, y);
  }
  return { found: mesh.count, n, worst: +worst.toFixed(3), tall: +tall.toFixed(2) };
});
ok('the ground under your feet on a dune is the sand you can see', dunes.n > 20 && dunes.worst < 0.12, JSON.stringify(dunes));

console.log('== the Protector finds you ==');
const hide = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const out = [];
  for (const [lvl, z0] of [[0, -40], [4, -40], [7, -40], [4, -340]]) {
    window.T.level(lvl); window.T.at(0, z0);
    const tall = E.world.colliders.filter((c) => c.max.y > 3).slice(0, 24); let never = 0; let n = 0;
    for (const c of tall) {
      const cx = (c.min.x + c.max.x) / 2; const cz = (c.min.z + c.max.z) / 2; const r = (c.max.z - c.min.z) / 2;
      const px = cx; const pz = cz + r + 0.7;
      if (E.world.queryAABB({ x: px - 0.5, y: 0.1, z: pz - 0.45 }, { x: px + 0.5, y: 1.5, z: pz + 0.5 }, []).length) continue;
      window.T.at(px, pz); E.monster.reset(); window.T.level(lvl);
      S.monster.pos.set(cx + 0.7, 0, cz - r - 14); n++;
      if (window.T.both(40, () => S.phase !== 'playing') < 0) never++;
    }
    out.push({ lvl, z0, n, never });
  }
  S.phase = 'playing';
  return out;
});
for (const h of hide) ok(`standing behind something does not save you (level ${h.lvl + 1}, ${h.z0 < -300 ? 'city' : 'forest'})`, h.n >= 6 && h.never / h.n <= 0.15, `${h.never} of ${h.n} never caught`);

const perch = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const out = { n: 0, never: 0, times: [] };
  // Small and full grown: the bigger he is the further out he has to circle.
  for (const [lvl, z0] of [[0, -60], [3, -60], [4, -130]]) {
    window.T.at(0, z0); window.T.level(lvl);
    const tops = E.world.colliders.filter((c) => c.max.y > 0.8 && c.max.y < 2.3 && c.max.x - c.min.x > 1.2 && c.max.z - c.min.z > 1.2).sort((a, b) => (b.max.x - b.min.x) - (a.max.x - a.min.x)).slice(0, 8);
    for (const c of tops) {
      const x = (c.min.x + c.max.x) / 2; const z = (c.min.z + c.max.z) / 2;
      window.T.at(x, z, c.max.y + 0.01); E.monster.reset(); window.T.level(lvl); S.monster.pos.set(x + 9, 0, z + 9); out.n++;
      const t = window.T.both(45, () => S.phase !== 'playing'); if (t < 0) out.never++; else out.times.push(+t.toFixed(1));
    }
  }
  S.phase = 'playing';
  return out;
});
ok('nor does standing on a rock, for ever', perch.n >= 8 && perch.never <= 1, `${perch.never} of ${perch.n} never caught; the rest after ${Math.min(...perch.times)}-${Math.max(...perch.times)}s`);

console.log('== over the falls ==');
const land = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; let inside = 0; let n = 0; let far = 0; const bad = [];
  for (const x of [-41, -30, -18, -12, -6, -3, 0, 3, 6, 11, 12, 18, 24, 35, 40]) {
    window.T.at(x, -300); S.player.boat = 0; E.falls.reset();
    S.player.pos.z = -322; let k = 0;
    while (S.phase === 'playing' && k++ < 200) { S.player.pos.z -= 0.5; E.falls.update(1 / 60, E.ctx); }
    k = 0; while (S.phase === 'falling' && k++ < 3000) E.falls.update(1 / 30, E.ctx);
    if (S.phase !== 'playing') { bad.push(`${x}:${S.phase}`); continue; }
    n++; const p = S.player.pos; far = Math.max(far, Math.abs(p.x - x));
    if (E.world.queryAABB({ x: p.x - 0.4, y: 0.05, z: p.z - 0.4 }, { x: p.x + 0.4, y: 1.4, z: p.z + 0.4 }, []).length) { inside++; bad.push(x); }
  }
  return { n, inside, far: +far.toFixed(1), bad };
});
ok('you never land inside something', land.n >= 12 && land.inside === 0, JSON.stringify(land));

console.log('== the canoe ==');
const canoe = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const out = {}; const tick = (n) => { for (let i = 0; i < n; i++) E.boats.update(1 / 60, E.ctx); };
  E.boats.reset(); window.T.at(0, -240); tick(1); const b = E.boats.debug().boats[0]; window.T.at(b.x, b.z + 0.3); tick(2);
  out.aboard = S.player.boat; S.input.jumpPressed = true; tick(3); out.stillAboard = S.player.boat;
  S.input.z = 1; tick(90); out.hull = +S.player.hull.toFixed(2); S.input.jumpPressed = true; tick(1); out.off = S.player.boat; tick(60); out.notSnatched = S.player.boat;
  const c = E.boats.debug().boats[0]; S.player.pos.set(c.x + 6, 0, c.z); tick(2); S.player.pos.set(c.x, 0, c.z); tick(1); out.again = S.player.boat; out.hullAgain = +S.player.hull.toFixed(2);
  S.input.z = 0; E.boats.reset(); S.player.boat = 0; return out;
});
ok('a tap on JUMP as you climb in does not throw you out', canoe.aboard === 1 && canoe.stillAboard === 1, JSON.stringify(canoe));
ok('and a canoe you jumped out of takes you again, with the hull it had left', canoe.off === 0 && canoe.notSnatched === 0 && canoe.again === 1 && Math.abs(canoe.hullAgain - canoe.hull) < 0.05);

console.log('== prizes and hazards ==');
const reach = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const kinds = E.emeems.kinds ? E.emeems.kinds() : null; return kinds && { golden: kinds.golden.magnetic, amaam: kinds.amaam.pickYMin, emeem: kinds.emeem.pickYMin };
});
ok('golden sweets fly to your hand like the others', !!reach && reach.golden === true, JSON.stringify(reach));
ok('and a glass float can be hopped', !!reach && reach.amaam > -0.9, reach ? `lets go above ${(-reach.amaam).toFixed(2)}m, a hop reaches 1.47m` : '');

console.log('== the score ==');
const score = await page.evaluate(async () => {
  const E = window.__EMEEM__; const S = E.state; const frame = () => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); });
  E.ctx.campaign.leave(); E.ctx.save.data.best = 3; E.ctx.save.flush(); S.best = 3; E.startRun(); S.monster.pos.set(80, 0, 80); await frame();
  E.ctx.addScore(4); E.bus.emit('collect', { points: 4, kind: 'emeem', position: S.player.pos.clone() }); await frame(); await frame();
  const d = document.querySelector('.emhud-delta'); const r = d ? d.getBoundingClientRect() : null;
  const out = { saved: localStorage.getItem('emeem.best'), pop: r && { text: d.textContent, left: Math.round(r.left), right: Math.round(r.right) }, w: innerWidth };
  E.startRun(); await frame(); S.monster.pos.set(80, 0, 80); E.ctx.addScore(4); await frame(); E.bus.emit('caught', {}); out.tie = !document.querySelector('.emhud-newbest').hidden;
  E.startRun(); await frame(); S.monster.pos.set(80, 0, 80); E.ctx.addScore(5); await frame(); E.bus.emit('caught', {}); out.record = !document.querySelector('.emhud-newbest').hidden;
  return out;
});
ok('a record is kept the moment it is set', score.saved === '4', `saved ${score.saved}`);
ok('the "+1" is on the screen, beside the score', !!score.pop && score.pop.right < score.w * 0.4, JSON.stringify(score.pop));
ok('equalling your best is not a new best', score.tie === false);
ok('beating it is', score.record === true);

console.log('== waiting for you ==');
const waits = await page.evaluate(async () => {
  const E = window.__EMEEM__; const S = E.state; const frames = (n) => new Promise((r) => { const t = () => (n-- > 0 ? requestAnimationFrame(t) : r()); t(); });
  E.startRun(); await frames(2); S.monster.pos.set(80, 0, 80); window.dispatchEvent(new Event('blur')); await frames(1);
  const t0 = S.time; const m0 = S.monster.pos.x; await frames(5);
  const out = { held: E.pause.held, frozen: S.time === t0 && S.monster.pos.x === m0 };
  [...document.querySelectorAll('.empz button')].find((b) => /carry on/i.test(b.textContent)).click(); await frames(1); out.counting = E.pause.held;
  const until = performance.now() + 20000; while (E.pause.held && performance.now() < until) await frames(1);
  await frames(3); out.back = !E.pause.held && S.time > t0 && S.phase === 'playing';
  return out;
});
ok('a call or a notification stops everything', waits.held && waits.frozen, JSON.stringify(waits));
ok('and it carries on after a count, not at once', waits.counting && waits.back);

const round = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const out = [];
  for (const x of [-150, 131, 260]) {
    window.T.at(x, -300); E.falls.reset(); let k = 0;
    while (S.phase === 'playing' && k++ < 120) { S.player.pos.z -= 0.5; E.falls.update(1 / 60, E.ctx); }
    out.push(`${x}: ${S.phase} at ${S.player.pos.z.toFixed(0)}`);
    k = 0; while (S.phase === 'falling' && k++ < 3000) E.falls.update(1 / 30, E.ctx);
  }
  return out;
});
ok('there is no way round the first lake to the city', round.every((r) => /falling/.test(r)), round.join(', '));

const stays = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state;
  const city = () => {
    // From just this side of the lip, looking at where the city starts.
    S.player.pos.set(0, 0, -312); E.world.primeAround(0, -312, 0); E.world.refreshProps(); E.engine.snapCamera(S.player.pos);
    E.world.update(1 / 60, E.ctx); let n = 0;
    E.world.group.traverse((o) => { if (o.isInstancedMesh && /^bld\d/.test(o.name)) n += o.count; });
    return n;
  };
  window.T.at(0, -300); E.falls.reset(); const before = city();
  S.player.pos.set(0, 0, -300); let k = 0; while (S.phase === 'playing' && k++ < 120) { S.player.pos.z -= 0.5; E.falls.update(1 / 60, E.ctx); }
  k = 0; while (S.phase === 'falling' && k++ < 3000) E.falls.update(1 / 30, E.ctx);
  return { before, after: city() };
});
ok('no city before the waterfall, and it stays once you have been over', stays.before === 0 && stays.after > 0, JSON.stringify(stays));

const skips = await page.evaluate(async () => {
  const E = window.__EMEEM__; const S = E.state; const save = E.ctx.save.data; const out = {};
  const over = () => { window.T.at(0, -300); E.falls.reset(); let k = 0; while (S.phase === 'playing' && k++ < 120) { S.player.pos.z -= 0.5; E.falls.update(1 / 60, E.ctx); } };
  save.falls = false; over(); out.first = E.falls.skip(); out.still = S.phase;
  let k = 0; while (S.phase === 'falling' && k++ < 3000) E.falls.update(1 / 30, E.ctx);
  out.seen = save.falls; over(); out.again = E.falls.skip(); out.after = S.phase;
  return out;
});
ok('the waterfall cannot be skipped the first time', skips.first === false && skips.still === 'falling', JSON.stringify(skips));
ok('and can be once you have seen it all', skips.seen && skips.again && skips.after === 'playing');

console.log('== where the parts meet ==');
const calls = await page.evaluate(async () => {
  const E = window.__EMEEM__; const S = E.state; const out = {}; const frames = (n) => new Promise((r) => { const t = () => (n-- > 0 ? requestAnimationFrame(t) : r()); t(); });
  window.T.at(0, -300); S.phase = 'playing'; E.falls.reset(); let k = 0; while (S.phase === 'playing' && k++ < 120) { S.player.pos.z -= 0.5; E.falls.update(1 / 60, E.ctx); }
  await frames(3); E.pause.pause(); await frames(2); await new Promise((r) => { setTimeout(r, 700); });
  const go = [...document.querySelectorAll('.empz button')].find((b) => /carry on/i.test(b.textContent)); const r = go.getBoundingClientRect();
  out.phase = S.phase; out.seen = +getComputedStyle(document.getElementById('ui-root')).opacity; out.size = getComputedStyle(go).fontSize; out.hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === go;
  go.click(); await frames(1); const pad = document.elementFromPoint(120, innerHeight - 90); out.through = !pad || !pad.closest('.empz');
  const until = performance.now() + 15000; while (E.pause.held && performance.now() < until) await frames(1);
  out.back = !E.pause.held; k = 0; while (S.phase === 'falling' && k++ < 3000) E.falls.update(1 / 30, E.ctx);
  return out;
});
ok('a pause during the waterfall can be seen and pressed', calls.phase === 'falling' && calls.seen > 0.9 && calls.hit && calls.back && calls.size === '17px', JSON.stringify(calls));
ok('while it counts you can already put a thumb on the pad', calls.through);

const magnet = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const run = (on) => {
    E.bus.emit('start'); S.monster.pos.set(90, 0, 90); window.T.hand(120); const before = S.stats.emeems;
    // Sweets never appear beside you, so walk: 25 seconds, straight up the middle.
    for (let i = 0; i < 1500; i++) {
      S.time += 1 / 60; S.power.magnetT = on ? 5 : 0; S.player.pos.z -= 0.1; S.player.grabPoint.copy(S.player.pos);
      if (i % 60 === 0) E.world.update(0.5, E.ctx);
      E.emeems.update(1 / 60, E.ctx);
    }
    const n = S.stats.emeems - before; S.power.magnetT = 0; return n;
  };
  return { off: run(false) + run(false), on: run(true) + run(true) };
});
ok('the magnet power-up pulls sweets in', magnet.on >= magnet.off + 3, JSON.stringify(magnet));

const kept = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const save = E.ctx.save.data; E.bus.emit('start'); S.monster.pos.set(90, 0, 90);
  save.endless.slots = [{ id: 'e01', value: 0, done: false }, ...save.endless.slots.filter((s) => s.id !== 'e01').slice(0, 2)]; S.phase = 'dead'; E.bus.emit('start');
  for (let i = 0; i < 7; i++) E.bus.emit('collect', { points: 1, kind: 'emeem', position: S.player.pos.clone() });
  E.bus.emit('nav', { to: 'menu' }); const out = { slot: save.endless.slots.find((s) => s.id === 'e01') }; E.bus.emit('start'); return out;
});
ok('stopping a run keeps what it did towards the missions', !!kept.slot && kept.slot.value === 7, JSON.stringify(kept));

const dry = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; E.campaign.start('night-1'); S.monster.pos.set(90, 0, 90); let k = 0;
  while (S.phase === 'playing' && S.player.pos.z < -300 && k++ < 2000) { S.player.pos.z += 0.12; E.falls.update(1 / 60, E.ctx); }
  const out = { phase: S.phase, z: +S.player.pos.z.toFixed(0) }; E.campaign.leave(); E.bus.emit('start'); return out;
});
ok('walking back to the lip from the city side is not a waterfall', dry.phase === 'playing', JSON.stringify(dry));

const looks = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const save = E.ctx.save.data; const was = { ...save.stars }; let mat = null;
  for (let i = 1; i <= 6; i++) for (const c of ['pines', 'peaks', 'shore', 'city']) save.stars[`${c}-${i}`] = 7;
  const seen = {}; for (const id of ['tanned', 'deep', 'marble', 'bronze', 'default']) {
    E.campaign.chooseLook(id); E.player.update(1 / 60, E.ctx);
    E.engine.scene.traverse((o) => { if (o.material && o.material.userData && o.material.userData.look) mat = o.material; }); seen[id] = mat ? mat.color.getHexString() : null;
  }
  save.stars = was; E.ctx.save.flush(); return seen;
});
ok('a hand you unlock is the hand you play with', new Set(Object.values(looks)).size === 5, JSON.stringify(looks));

const shown = await page.evaluate(async () => {
  const E = window.__EMEEM__; const S = E.state; const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  E.bus.emit('start'); window.T.at(0, -60); E.engine.snapCamera(S.player.pos); S.monster.pos.set(70, 0, 40);
  ['shield', 'boots', 'magnet', 'decoy', 'hourglass'].forEach((k, i) => E.pickups.spawnPower(k, -6 + i * 3, -68));
  [['gate', 0, -76], ['lantern', -3, -72], ['key', 3, -72]].forEach(([kind, x, z]) => E.pickups.placeQuest({ kind, x, z }));
  ['thorns', 'mud', 'quicksand', 'vents', 'rocks'].forEach((k, i) => E.hazards.place(k, -8 + i * 4, -74, 1.6));
  const t0 = S.time; while (S.time - t0 < 0.5 && S.phase === 'playing') await wait(100); return S.phase;
});
ok('every power-up, quest item and hazard draws', shown === 'playing' && errors.length === 0, errors.slice(0, 2).join(' | '));

const sunk = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const out = { n: 0, low: 0, top: 0 };
  E.campaign.start('shore-1'); const P = S.player.pos;
  for (let i = 0; i < 400 && out.n < 12; i++) {
    const x = P.x + (i % 20 - 10) * 2.3; const z = P.z - 12 - Math.floor(i / 20) * 2.1; const gy = E.world.sampleGroundY(x, z);
    if (gy < 0.5) continue; const e = E.pickups.spawnPower('boots', x, z); if (!e) break; out.n++; out.top = Math.max(out.top, +gy.toFixed(2)); if (!(e.gy >= gy - 0.01)) out.low++; e.active = false;
  }
  E.campaign.leave(); E.bus.emit('start'); return out;
});
ok('a power-up on a dune stands on it', sunk.n > 3 && sunk.low === 0, JSON.stringify(sunk));

const turned = await page.evaluate(() => {
  const E = window.__EMEEM__; const S = E.state; const m = S.monster;
  window.T.at(0, -60); m.pos.set(0, 0, -61.2);            // you have run into the back of him
  E.bus.emit('caught'); for (let i = 0; i < 40; i++) E.monster.update(1 / 60, E.ctx);
  const d = Math.atan2(-(S.player.pos.x - m.pos.x), -(S.player.pos.z - m.pos.z)) - E.monster.group.rotation.y;
  return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
});
ok('he turns to face what he has caught', turned < 0.2, `${turned.toFixed(2)} radians off`);

// 384 high at 2.6 dots each is 998.4, a canvas of 998, and the picture was put back 997
// high after his portrait: a black line along the top. Tried at the sizes that did it.
const edges = await page.evaluate(() => {
  const E = window.__EMEEM__, R = E.engine.renderer, was = R.getPixelRatio(), W = window.innerWidth, H = window.innerHeight, out = [];
  window.T.at(0, -60);
  for (const r of [1.6, 2.35, 2.6, 2.625]) {
    let n = 0;
    for (let h = 300; h < 430 && n < 3; h++) {
      const c = Math.floor(h * r); if (Math.floor((c / r) * r) === c) continue;
      n++; R.setPixelRatio(r); R.setSize(60, h, false); E.engine.render();
      const v = R.getViewport({ copy(a) { return [a.z, a.w]; } });
      out.push([r, h, c, R.domElement.height, Math.floor(v[1] * r), Math.floor(v[0] * r) === R.domElement.width]);
    }
  }
  R.setPixelRatio(was); R.setSize(W, H, false); return out;
});
ok('the picture reaches all four edges, whatever the size of the screen', edges.length > 3 && edges.every((e) => e[2] === e[3] && e[3] === e[4] && e[5]), JSON.stringify(edges.slice(0, 4)));

// Over a lake in a canoe and on through the city, with him swimming after you: he used to
// be 130 m back for a minute, and the card under his face said 99 all along. The third lake,
// because the second is frozen over in endless mode: how he does on ice is asked in ice.mjs.
const behind = await page.evaluate(async () => {
  const E = window.__EMEEM__; const S = E.state; const m = S.monster, P = S.player.pos, out = {};
  const L = E.world.lakeZ0 + 2 * E.world.lakePeriod, half = E.world.lakeHalfZ;
  for (const lv of [0, 2, 5]) {
    window.T.at(0, -(L - half - 60)); E.monster.reset(); S.level = E.CONFIG.levels[lv]; m.pos.set(2, 0, P.z + 26);
    let most = 0, wet = 0, slow = 0, swam = 0; const dt = 1 / 120;
    for (let t = 0; t < 60; t += dt) {
      S.level = E.CONFIG.levels[lv]; P.z -= (Math.abs(-P.z - L) < half ? 8.6 : 7.2) * dt; E.monster.fixedUpdate(dt, E.ctx);
      most = Math.max(most, m.distanceToPlayer); if (m.wet > 0.5) { wet += dt; swam += Math.hypot(m.vel.x, m.vel.z) * dt; }
    }
    out[lv] = { most: Math.round(most), end: Math.round(m.distanceToPlayer), swam: +(swam / Math.max(wet, 0.01)).toFixed(1) };
  }
  // Near you he still pays for every metre of water.
  window.T.at(0, -(L - 10)); E.monster.reset(); m.pos.set(0, 0, P.z + 20); for (let t = 0; t < 4; t += 1 / 120) { S.level = E.CONFIG.levels[0]; E.monster.fixedUpdate(1 / 120, E.ctx); } out.near = +m.speed.toFixed(2);
  window.T.at(0, -60); m.pos.set(0, 0, P.z + 130); const f = E.monster.fixedUpdate; E.monster.fixedUpdate = () => {}; for (let n = 0; n < 4; n++) await new Promise((r) => requestAnimationFrame(r));
  out.card = document.querySelector('.emhud-portdist').textContent; E.monster.fixedUpdate = f; return out;
});
ok('he is never left behind for good, whatever you cross', [0, 2, 5].every((k) => behind[k].most < 95 && behind[k].end < 80), JSON.stringify(behind));
ok('and close behind you he still swims at his own slow pace', behind.near < 2.8, `${behind.near} m/s`);
ok('the card says how far off he really is', /^1(29|3\d)m$/.test(behind.card), behind.card);

const card = await page.evaluate(() => {
  const el = document.createElement('div'); el.id = 'x'; const before = document.getElementById('loading'); return { gone: !before, script: [...document.scripts].some((s) => !s.src && /Try again|location\.reload/.test(s.textContent)) };
});
ok('a loading failure can always say so', card.script);
ok('no errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
console.log(failed ? `\n${failed} FIX CHECK(S) FAILED` : '\nEvery fixed bug is still fixed.');
process.exit(failed ? 1 : 0);
