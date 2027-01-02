/**
 * EMEEM - Learn mode, played in the real game.
 *
 * tools/learn-node.mjs has played ten thousand rounds of the rules. This is the
 * rest of it: that a hand that is steered with the keys can play them, that what
 * lies in the grass is what is asked for and can be read, that nobody is ever
 * stuck, and that the ordinary game is exactly what it was, before and after.
 *
 * As in tools/friends.mjs the page's frame loop is held and handed its clock from
 * here: every frame is the real frame, and only the ones something is measured in
 * are drawn. All times are GAME time.
 *
 * Usage: node tools/learn.mjs [--url http://127.0.0.1:4199/] [--q 1] [--only door,rounds,kinds,over,after,caught,time,walk,break,signs,cards,sizes,stuck,same,cost,thirteen]
 * Those that go through every step take `--part 1/3` as well, for a machine that has other things to do, or `--steps clock,coins`.
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { STEPS, dinnerOf } from '../src/learn/steps.js';
import { answer } from './learn-answers.mjs';
import { makeLearn, sayOf } from '../src/core/learn.js';
import { cardOf } from '../src/ui/learnHelp.js';
import { IDEAS } from '../src/ui/learnPictures.js';

const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : ''; };
const URL = arg('--url') || 'http://127.0.0.1:4199/', Q = arg('--q') || '1';
const ONLY = arg('--only') ? arg('--only').split(',') : null;
/** `--size 1280x720` is for the cost alone: what is measured in the picture is measured on a phone. */
const [WIDE, HIGH] = (arg('--size') || '844x390').split('x').map(Number);
/** `thirteen` draws the whole picture many times over and takes minutes here, so it is asked for by name. */
const STEP = arg('--steps') ? arg('--steps').split(',') : null, [PART, OF] = (arg('--part') || '1/1').split('/').map(Number), part = (list) => list.filter((_, i) => i % OF === PART - 1);
/** Where a step is, by its name. */
const at = (kind, id) => { const i = STEPS[kind].findIndex((s) => s.id === id); if (i < 0) throw new Error(`no step ${kind} ${id}`); return i; };
const ALL = Object.entries(STEPS).flatMap(([kind, l]) => l.map((s, i) => ({ kind, i, id: s.id, grade: s.grade, think: s.think }))).filter((s) => !STEP || STEP.includes(s.id));
const doing = (name) => (ONLY ? ONLY.includes(name) : name !== 'thirteen');
const PINNED = '/opt/pw-browsers/chromium';
const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail !== '' ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label + (detail !== '' ? ': ' + detail : ''));
};

const browser = await chromium.launch({
  ...(existsSync(PINNED) ? { executablePath: PINNED } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: WIDE, height: HIGH }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const errors = [], asked = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
page.on('request', (r) => { if (!r.url().startsWith(URL) && !/^(data|blob):/.test(r.url())) asked.push(r.url()); });
await page.addInitScript(() => {
  let asked = [];
  window.__held = null;
  const all = (now) => { const turn = asked; asked = []; for (const f of turn) f(now); };
  window.requestAnimationFrame = (f) => { asked.push(f); window.__held = all; return 0; };
});
await page.goto(`${URL}${URL.includes('?') ? '&' : '?'}q=${Q}&post=0`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 120000, polling: 100 });

await page.evaluate(() => {
  const E = window.__EMEEM__, S = E.state, L = E.learn, draw = E.engine.render, chance = Math.random;
  let now = performance.now();
  const T = window.__T = {
    step(n = 1, drawn = false, dt = 1 / 30) { for (let i = 0; i < n; i++) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; T.time += dt; T.watch(); } },
    time: 0, watch() {},
    key(code, down) { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); },
    halt() { for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space']) T.key(c, false); },
    still: 0,
    /** Steers with the keys a child would press, and hops when something is in the way. */
    steer(x, z) {
      const p = S.player.pos, dx = x - p.x, dz = z - p.z;
      T.key('KeyD', dx > 0.35); T.key('KeyA', dx < -0.35); T.key('KeyW', dz < -0.3); T.key('KeyS', dz > 0.3);
      T.still = Math.hypot(S.player.vel.x, S.player.vel.z) < 1.5 ? T.still + 1 : 0;
      T.key('Space', T.still % 10 > 2 && T.still % 10 < 6);
    },
    until(f, max = 900) { let i = 0; for (; i < max && !f(); i++) T.step(); return i < max; },
    /** Runs to a sign until it has been taken. False if it took longer than twenty seconds. */
    fetch(text) {
      const got = () => L.view.q.got.length + L.view.q.misses, was = got(), q = L.view.q; let best = 1e9, stuck = 0, way = 0;
      const fine = T.until(() => {
        if (L.view.q !== q || got() !== was || L.stage !== 'play') return true;
        const p = S.player.pos, o = L.lying.filter((l) => l.text === text).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
        // Round the others, as anybody would; and who gets no nearer for two seconds goes round the other side, and then straight on.
        if (o) { const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < best - 0.3) { best = d; stuck = 0; } else if (++stuck > 60) { way = (way + 1) % 3; stuck = 0; best = d; } }
        if (o) { const w = way === 2 ? null : L.lying.find((l) => l !== o && l.text !== text && Math.hypot(l.x - p.x, l.z - p.z) < 3.4 && (l.x - p.x) * (o.x - p.x) + (l.z - p.z) * (o.z - p.z) > 0); if (w) { const sx = (w.x - p.x) * (o.z - p.z) - (w.z - p.z) * (o.x - p.x) > 0 === (way === 0) ? 1 : -1, d = Math.hypot(o.x - p.x, o.z - p.z) || 1; T.steer(p.x - sx * (o.z - p.z) / d * -4 * -1 + (o.x - p.x) / d * 2, p.z + sx * (o.x - p.x) / d * -4 * -1 + (o.z - p.z) / d * 2); } else T.steer(o.x, o.z); } else T.halt();
        return false;
      }, 600);
      T.halt();
      return fine;
    },
    /** Who stands where, and what is solid thereabouts, for when somebody does not get there. */
    where(fit) {
      const p = S.player.pos, at = (o) => `${(o.x - p.x).toFixed(1)},${(o.z - p.z).toFixed(1)}`, B = p.clone(), C = p.clone(), hits = []; B.x -= 9; B.y = 0.1; B.z -= 20; C.x += 9; C.y = 1.2; C.z += 3;
      E.world.queryAABB(B, C, hits);
      return `you ${p.x.toFixed(1)},${p.z.toFixed(1)}; wanted ${fit}; ${L.lying.map((l) => `${l.text} ${at(l)} half ${l.half.toFixed(1)} age ${l.age.toFixed(0)}`).join(' | ')}; solid ${hits.map((b) => `${(b.min.x - p.x).toFixed(1)}..${(b.max.x - p.x).toFixed(1)},${(b.min.z - p.z).toFixed(1)}..${(b.max.z - p.z).toFixed(1)}`).join(' ')}`;
    },
    /** To the end of the round. `knows` says whether the next answer is the right one. */
    play(knows = () => true) {
      const r = { asked: [], kind: L.core.round && L.core.round.kind, misses: 0, slow: 0, time: 0 }, t0 = T.time;
      for (let k = 0; k < 80 && L.stage !== 'cheer'; k++) {
        if (!T.until(() => L.stage === 'play' || L.stage === 'cheer', 400)) { r.lost = L.stage; break; }
        if (L.stage === 'cheer') break;
        const q = L.view.q; if (r.asked[r.asked.length - 1] !== q.id) r.asked.push(q.id);
        const fit = L.fits(), no = L.lying.map((l) => l.text).filter((x) => !fit.includes(x)), m = q.misses;
        if (!fit.length || !L.lying.some((l) => fit.includes(l.text))) { if (!T.until(() => L.stage !== 'play' || L.lying.some((l) => L.fits().includes(l.text)), 60)) { r.lost = `nothing that fits ${q.id}`; break; } continue; }
        if (!T.fetch(!knows() && no.length ? no[0] : L.lying.find((l) => fit.includes(l.text)).text)) { r.slow++; if (r.slow > 2) { r.lost = `cannot get at it, ${q.id}: ${T.where(fit)}`; break; } }
        r.misses += q.misses - m;
      }
      r.time = T.time - t0; r.stage = L.stage; r.brave = L.view.cheer && L.view.cheer.brave.slice(); r.line = L.view.cheer && L.view.cheer.line;
      return r;
    },
    /**
     * Puts somebody at a step, by its place in the list, with nothing that has to come back. Another grade
     * and back again, so that what went wrong in the step before is forgotten: after two of those something
     * easier is asked, and it is another step that is looked at.
     */
    at(kind, step) { const C = L.core, g = C.data.grade; C.setGrade(g === 2 ? 3 : 2); C.setGrade(g); C.data.step[kind] = step; C.data.due = {}; },
    /** The same round with just these questions in it, or as the game would have it again. */
    asks: null,
    only(...ids) { const C = L.core; if (!T.round) { T.round = C.nextRound; C.nextRound = () => { const R = T.round(); if (T.asks) R.ids = T.asks.slice(); return R; }; } T.asks = ids.length ? ids : null; },
    begin(kind, step, place, ...ids) { T.at(kind, step); T.only(...ids); L.start(kind, place); T.until(() => L.stage === 'play', 400); T.only(); return L.view.q; },
    /** The middle of a sign as it stands there, and half of what it takes each way. */
    box(s) { const V = E.ctx.THREE.Vector3, c = E.engine.camera, a = new V(s.x, s.y + s.half[1] * s.size * 0.95, s.z), m = a.clone().project(c), e = a.clone().setX(a.x + s.half[0] * s.size).project(c), u = a.clone().setY(a.y + s.half[1] * s.size).project(c), w = innerWidth / 2, h = innerHeight / 2, t = s.tall * s.size * 0.5, hi = a.clone().setY(a.y + t).project(c), lo = a.clone().setY(a.y - t).project(c); return { x: (m.x + 1) * w, y: (1 - m.y) * h, w: (e.x - m.x) * w, h: (u.y - m.y) * h, ink: (hi.y - lo.y) * h }; },
    seeded(s) { Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }, unseeded() { Math.random = chance; },
    /** Everything Learn mode lays a hand on. */
    state() {
      return JSON.stringify({
        mode: S.mode, phase: S.phase, spawn: S.spawn, env: S.env, threat: S.threat, pick: S.pickups.enabled && [...S.pickups.enabled], haz: S.hazards.enabled && [...S.hazards.enabled], still: E.cars.still, shield: S.power.shield,
        shown: [E.emeems.group.visible, E.pickups.group.visible, E.ctx.hazards.group ? E.ctx.hazards.group.visible : 0], cls: [...document.body.classList].filter((c) => /learn|rest|emln/.test(c)), cam: E.engine.isCinematic(), glade: L.glade(0, 0, 9), signs: !!(L.signs && L.signs.group.visible), status: E.campaign.status,
      });
    },
    ordinary() {
      T.halt(); E.bus.emit('nav', { to: 'menu' }); T.step(2); T.seeded(7); E.bus.emit('start');
      const at = T.state(), own = E.monster.fixedUpdate;
      // The game counts in sixtieths and so does this: half of one, once, or a rounding decides whether he has gone a step further.
      if (!T.half) { T.half = true; T.step(1, false, 1 / 120); }
      T.step(20); T.step(1, true);
      const g = E.engine.gpu, r = { at, own: !T.own || T.own === own, calls: g.calls, tris: g.triangles, emeems: E.emeems.group.children.filter((c) => c.visible).length, pos: [S.player.pos.x, S.player.pos.z, S.monster.pos.x, S.monster.pos.z].map((v) => v.toFixed(3)).join() };
      T.own = own; T.unseeded(); return r;
    },
    /** Every sign as it is in the picture: middle and half size in dots, and what of it is not as it should be. */
    looked() {
      const w = innerWidth / 2, h = innerHeight / 2;
      const pad = [...document.querySelectorAll('.emtc-btn, .emhud-port, .emln-card')].map((b) => b.getBoundingClientRect()).filter((b) => b.width);
      const list = L.lying.map((o) => ({ t: o.text, ...T.box(L.signs.find(o.key)) }));
      let gap = 1e9, pair = ''; for (const a of list) for (const b of list) if (a !== b) { const g = Math.abs(a.x - b.x) / (a.w + b.w); if (g < gap) { gap = g; pair = `${a.t} ${b.t}`; } }
      return {
        n: list.length, gap, pair, text: list.map((s) => s.t).join(' '),
        out: list.filter((s) => s.x - s.w < 0 || s.x + s.w > w * 2 || s.y < 0 || s.y > h * 2).map((s) => s.t),
        // What is written on it, and not the last of the rim: nothing may lie over that.
        under: list.filter((s) => pad.some((b) => s.x + s.w * 0.8 > b.left && s.x - s.w * 0.8 < b.right && s.y + s.h * 0.72 > b.top && s.y - s.h * 0.72 < b.bottom)).map((s) => s.t),
      };
    },
    level() { T.halt(); T.seeded(7); E.campaign.start('shore-1'); const at = T.state(); T.step(20); T.step(1, true); const g = E.engine.gpu, r = { at, calls: g.calls, tris: g.triangles, title: S.mode }; T.unseeded(); return r; },
  };
});
const T = (f, a) => page.evaluate(f, a);
// Twice, because the very first run still has to build some of its world.
const before = doing('same') ? await T(() => { __T.ordinary(); __T.level(); return [__T.ordinary(), __T.level()]; }) : null;
await T(() => { __EMEEM__.bus.emit('nav', { to: 'menu' }); __T.step(2); });

/* ------------------------------------------------------------------ the door */
console.log('== the way in ==');
await page.click('.emhud-btn:has-text("Learn")');
await page.waitForFunction(() => window.__EMEEM__.learn.view.ready, null, { timeout: 60000, polling: 100 });
await T(() => __T.step(6, true));
if (doing('door')) {
  const t = await page.$$eval('.emln-tile', (b) => b.map((x) => { const r = x.getBoundingClientRect(); return [x.textContent.replace(/[^A-Za-z]/g, ''), Math.round(r.width), Math.round(r.height), r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight]; }));
  ok('four big pictures, all of them on the screen', t.length === 4 && t.every((x) => x[1] >= 120 && x[2] >= 120 && x[3]), t.map((x) => x.slice(0, 3).join(' ')).join(', '));
  const g = async () => page.$$eval('.emln-grade', (b) => b.map((x) => { const r = x.getBoundingClientRect(), c = getComputedStyle(x, '::before'); return [x.textContent, x.getAttribute('aria-pressed') === 'true', Math.min(r.width, r.height) >= 44 && r.bottom <= innerHeight, c.content !== 'none', Math.round(r.width)]; }));
  const two = await g(); await page.click('.emln-grade:has-text("4")'); const four = await g();
  ok('grades 2 to 5 to choose from, 2 the first time, each large enough for a finger', two.map((x) => x[0]).join() === '2,3,4,5' && two.every((x) => x[2]) && two.filter((x) => x[1]).map((x) => x[0]).join() === '2', two.map((x) => `${x[0]}${x[1] ? ' chosen' : ''} ${x[4]} px`).join(', '));
  ok('and the one that is chosen is marked by more than its colour', four.filter((x) => x[1]).map((x) => x[0]).join() === '4' && four.every((x) => x[1] === x[3]), four.map((x) => `${x[0]}${x[3] ? ' with a tick' : ''}`).join(', '));
  ok('it is kept, and begins at the first step of that grade', await T((i) => { const d = JSON.parse(localStorage.getItem('emeem.learn')); return d.grade === 4 && d.step.numbers === i; }, STEPS.numbers.findIndex((s) => s.grade === 4)));
  await page.click('.emln-grade:has-text("2")');
  await page.click('.emln-door'); await page.waitForTimeout(300);
  ok('a tap does not open the parents\' door', !(await page.isVisible('.emln-parents')));
  const d = await page.locator('.emln-door').boundingBox();
  await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await page.mouse.down(); await page.waitForTimeout(1300); await page.mouse.up(); await page.waitForTimeout(1000);
  ok('nor does a second of holding', !(await page.isVisible('.emln-parents')));
  await page.mouse.down(); await page.waitForTimeout(2250); await page.mouse.up();
  ok('two seconds do', await page.isVisible('.emln-parents'));
  const txt = await page.innerText('.emln-parents');
  ok('it says how long, how it goes, and that nothing is sent', /Minutes of play/.test(txt) && /Make 100/.test(txt) && /Grade 2/i.test(txt) && /Grade 5/i.test(txt) && /on this device only/.test(txt) && /Start over/.test(txt));
  await page.click('.emln-mins button:has-text("10")');
  ok('the time a parent sets is kept', await T(() => JSON.parse(localStorage.getItem('emeem.learn')).minutes === 10));
  await page.click('.emln-mins button:has-text("20")');
  await page.click('.emln-parents >> text=Start over'); ok('starting over asks first', await T(() => /Forget everything/.test(document.querySelector('.emln-parents').innerText)));
  await page.click('.emln-parents >> text=Close');
}
await page.click('.emln-tile[data-kind=numbers]');
ok('a tap on a picture and the round is on', await T(() => { const L = __EMEEM__.learn, n = __EMEEM__.engine.renderer.info.programs.length; __T.until(() => L.stage === 'play', 120); __T.step(25, false); __T.step(1, true); window.__new = __EMEEM__.engine.renderer.info.programs.length - n; window.__names = __EMEEM__.engine.renderer.info.programs.slice(n).map((p) => p.name + ' ' + p.cacheKey.slice(0, 60)); return L.on && __EMEEM__.state.mode === 'learn' && __EMEEM__.state.phase === 'playing' && L.lying.length > 0; }));

/** What a finger would touch in the middle of each of these, if it is not the thing itself. */
const covered = (list) => T((list) => list.flatMap((q) => [...document.querySelectorAll(q)].filter((b) => getComputedStyle(b).visibility === 'visible').map((b) => { const r = b.getBoundingClientRect(), e = r.width ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null; return e && (e === b || b.contains(e)) ? '' : `${q}: ${r.width ? e && (e.className.baseVal ?? e.className) : 'not shown'}`; })).filter(Boolean), list);
if (doing('door')) {
  // With a finger, as on a phone: everything else in here is steered with keys, which nothing can lie on top of.
  const over = await covered(['.emtc-btn', '.empz-btn']);
  ok('nothing lies over the arrows, JUMP or the pause button', !over.length, over.slice(0, 3).join(', '));
  const up = await page.locator('.emtc-btn[data-dir]').evaluateAll((b) => { const r = b.map((x) => x.getBoundingClientRect()).sort((p, q) => p.top - q.top || 0), m = r.slice(0, 3).sort((p, q) => p.left - q.left)[1]; return [m.left + m.width / 2, m.top + m.height / 2]; });
  const cdp = await page.context().newCDPSession(page), z = await T(() => __EMEEM__.state.player.pos.z);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: up[0], y: up[1] }] }); await T(() => __T.step(12));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); const z2 = await T(() => { __T.step(6); return __EMEEM__.state.player.pos.z; });
  ok('a finger on the arrow makes the hand run', z - z2 > 1, `${(z - z2).toFixed(1)} m`);
  await page.tap('.empz-btn', { timeout: 5000 }).catch(() => {}); const held = await T(() => __EMEEM__.pause.held);
  ok('a tap on the pause button holds it all', held);
  await page.tap('.empz button:has-text("Carry on")', { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(100); await T(() => { for (let i = 0; i < 20000 && __EMEEM__.pause.held; i++) __T.step(); });
  ok('and it goes on from there, with the same question', await T(() => !__EMEEM__.pause.held && __EMEEM__.learn.stage === 'play' && __EMEEM__.learn.lying.length > 0));
  const first = await T(() => { const L = __EMEEM__.learn, q = L.view.q && L.view.q.id; __T.halt(); const say = __T.until(() => L.view.say === 'Run to one!', 200); __T.fetch(L.fits()[0]); __T.until(() => L.stage === 'play'); let again = 0; for (let i = 0; i < 240; i++) { __T.step(); if (L.view.say === 'Run to one!') again++; } return [q, say, again]; });
  ok('the first question ever: who stands there is told to run to one, and never again after that', first[1] && !first[2], first.join());
}

/* --------------------------------------------------------------- the rounds */
if (doing('rounds')) {
  console.log('== a round of every kind, in every place ==');
  const plan = part([['numbers', 'facts', 'forest'], ['numbers', 'make100', 'beach'], ['numbers', 'count', 'city'], ['numbers', 'clock', 'forest'], ['numbers', 'only', 'beach'], ['numbers', 'alike', 'city'], ['numbers', 'times2', 'forest'], ['numbers', 'primes', 'beach'], ['numbers', 'first', 'city'], ['words', 'spell', 'beach'], ['words', 'two', 'city'], ['words', 'past', 'forest'], ['words', 'chunks', 'beach'], ['words', 'belongs', 'city'], ['remember', 'mem5', 'beach'], ['remember', 'back4', 'city'], ['remember', 'tally', 'forest']].map(([k, id, p]) => [k, at(k, id), p]));
  for (const [kind, step, place] of plan) {
    const r = await T(([kind, step, place]) => { const L = __EMEEM__.learn; __T.at(kind, step); L.start(kind, place); __T.until(() => L.stage === 'play'); const where = L.placeName(); __T.seen = new Set(); return { ...__T.play(), where }; }, [kind, step, place]);
    ok(`${kind}, step ${step + 1}, ${place}`, r.stage === 'cheer' && !r.lost && r.where === place, `${r.asked.join(' ')} in ${r.time.toFixed(0)} s${r.misses ? `, ${r.misses} touched by mistake` : ''}${r.lost ? `, LOST: ${r.lost}` : ''}`);
  }
  const m = await T(() => { const L = __EMEEM__.learn, kinds = []; for (const k of ['numbers', 'words']) __T.at(k, 1); __T.only(); L.start('mix', 'forest'); for (let i = 0; i < 4; i++) { __T.until(() => L.stage === 'play'); const r = __T.play(); kinds.push(r.kind); __T.until(() => L.stage !== 'cheer'); } return kinds; });
  ok('mix: a round of each in turn', new Set(m.slice(0, 3)).size === 3 && m[3] === m[0], m.join(' '));
}

/* ------------------------------------- nobody is ever kept from a stone */
if (doing('reach')) {
  console.log('== round after round: every stone can be got at ==');
  const lost = [], n = Number(arg('--rounds') || 30); let asks = 0, slow = 0, missed = 0;
  for (let k = 0; k < n; k++) {
    const { kind, i } = ALL[(k * 17 + PART * 5) % ALL.length], place = ['forest', 'beach', 'city'][k % 3];
    const r = await T(([kind, i, place]) => { const L = __EMEEM__.learn; __T.only(); __T.at(kind, i); L.start(kind, place); __T.until(() => L.stage === 'play'); return __T.play(); }, [kind, i, place]);
    asks += r.asked.length; slow += r.slow; missed += r.misses; if (r.lost || r.stage !== 'cheer') lost.push(`${place} ${r.lost || r.stage}`);
  }
  ok('every one of them, in all three places', !lost.length, `${n} rounds, ${asks} questions, ${slow} times longer than twenty seconds, ${missed} touched by mistake${lost.map((l) => `\n        ${l}`).join('')}`);
}

/* ------------------------------------------ every kind of question, seen */
if (doing('kinds')) {
  // What is written on the card and on the stones, read off the screen and worked out a second time.
  console.log('== one of every kind: what is on the screen is right ==');
  const poor = []; let n = 0, last = '';
  for (const { kind, i, id } of part(ALL)) for (const k of [1, 5]) {
    const pool = STEPS[kind][i].pool, ask = pool[(k * 7) % pool.length];
    const r = await T(([kind, i, ask, place]) => { const L = __EMEEM__.learn, q = __T.begin(kind, i, place, ask); __T.step(2); const c = document.querySelector('.emln-card'), o = { q: JSON.parse(JSON.stringify(q)), field: L.lying.map((l) => l.text), signs: L.signs.all.filter((s) => s.mode !== 'off').map((s) => s.text), card: c ? c.innerText.replace(/\s+/g, ' ') : '' }; const e = __T.play(); o.got = q.got.slice(); o.end = e.stage; o.lost = e.lost; return o; }, [kind, i, ask, ['forest', 'beach', 'city'][n % 3]]);
    const a = answer(r.q), g = r.got, good = a.sum ? g.reduce((x, y) => x + +y, a.from) === a.sum : a.any ? g.length === a.need && g.every((x) => a.any.includes(x)) : a.spell ? g.join('') === a.spell : g.join() === a.row.join();
    n++; last = `${r.card}: ${g}`;
    if (r.end !== 'cheer' || r.lost) poor.push(`${ask}: ${r.lost || r.end}`);
    if (r.field.slice().sort().join() !== r.signs.slice().sort().join() || r.field.length !== r.q.field.length) poor.push(`${ask}: ${r.signs} on the stones, ${r.q.field} meant`);
    if (!r.card || !good) poor.push(`${ask}: took ${g}, and it is ${JSON.stringify(a)}`);
  }
  ok('every one of them can be played to its end, and what was taken is what is right', !poor.length, `${n} questions, the last "${last}" ${poor.slice(0, 4).join('; ')}`);
}

/* ---------------------------------------------------------------- too much */
if (doing('over')) {
  console.log('== too much, and put right ==');
  const r = await T((step) => {
    const E = __EMEEM__, L = E.learn, o = {}; let hops = 0;
    __T.at('numbers', step); L.start('numbers', 'forest');
    for (let k = 0; k < 12; k++) {
      __T.until(() => L.stage === 'play'); const q = L.view.q, big = L.lying.find((l) => +l.text + q.total > q.goal);
      if (!big) { __T.fetch(L.fits()[0]); continue; }
      o.was = q.total; o.sign = big.text; __T.fetch(big.text); o.say = L.view.say; o.total = q.total; o.card = document.querySelector('.emln-top').innerText; o.misses = q.misses;
      __T.until(() => L.lying.some((l) => l.text === o.sign), 40); o.back = L.lying.some((l) => l.text === o.sign);
      for (let i = 0; i < 40; i++) { __T.step(); if (L.signs.all.some((s) => s.sweet === 'over')) hops++; } o.hops = hops;
      break;
    }
    const rest = __T.play(); o.end = rest.stage; o.brave = rest.brave; o.line = rest.line; return o;
  }, at('numbers', 'make100'));
  ok('it says what it is', r.say === `That is ${r.was + +r.sign}` && r.card.includes(r.say), `${r.was} and ${r.sign}: "${r.say}"`);
  ok('nothing is taken away, and the last one hops out again on to the grass', r.total === r.was && r.back && r.hops > 5);
  ok('the round goes on to its end, and going on was brave', r.end === 'cheer' && r.brave.includes('again'), `"${r.line}" ${r.brave}`);
}

/* ------------------------------------------ after a miss, and when it is done */
if (doing('after')) {
  console.log('== after one that was not wanted, and when it is found ==');
  const r = await T((plan) => {
    const E = __EMEEM__, L = E.learn, o = { n: 0, out: [], under: [], same: 0, gone: 0, slow: [] };
    for (const [kind, step, place] of plan) for (let k = 0; k < 2; k++) {
      __T.at(kind, step); L.start(kind, place); __T.until(() => L.stage === 'play'); __T.step(20);
      const q = L.view.q, was = L.lying.map((l) => l.text).join(), no = L.lying.find((l) => !L.fits().includes(l.text)); if (!no) continue;
      __T.fetch(no.text); if (q.misses !== 1) continue;
      __T.step(3); o.gone += L.lying.length === 0; const t = __T.time; __T.until(() => L.lying.length === q.field.length, 90); o.slow.push(__T.time - t); __T.step(22);
      // All of them are there again, and as well to be seen as the first time.
      const s = __T.looked(); o.n++; o.out.push(...s.out); o.under.push(...s.under); o.same += s.text.split(' ').join() === was; o.short = o.short || (s.n !== q.field.length && `${s.n} of ${q.field.length}`);
    }
    return o;
  }, [['remember', at('remember', 'mem5'), 'forest'], ['words', at('words', 'opposite'), 'beach'], ['numbers', at('numbers', 'clock'), 'city'], ['numbers', at('numbers', 'alike'), 'forest'], ['words', at('words', 'spell'), 'city']]);
  ok('the others go under for a breath, and come up again, all of them', r.n >= 7 && r.gone === r.n && !r.short && Math.max(...r.slow) < 1.5, `${r.n} times, after ${Math.max(...r.slow).toFixed(1)} s ${r.short || ''}`);
  ok('in front of you: none at the edge of the picture, none under a thumb', !r.out.length && !r.under.length, `${r.out.join(' ')} ${r.under.join(' ')}`);
  ok('and in another order, so that there is no row to run along', r.same <= 2, `${r.same} times the same`);
  const f = await T((step) => {
    const E = __EMEEM__, L = E.learn, o = {}; const q = __T.begin('numbers', step, 'forest', 'make:100:60:25', 'make:100:40');
    for (let k = 0; k < 30 && L.stage !== 'done'; k++) { __T.until(() => L.stage === 'play'); __T.fetch(L.fits()[0]); }
    __T.step(2); o.card = document.querySelector('.emln-title').innerText; o.sum = [...q.start, ...q.got].join(' + ') + ` = ${q.goal}`; const t = __T.time; __T.until(() => document.querySelector('.emln-title') && document.querySelector('.emln-title').innerText !== o.card, 200); o.stood = __T.time - t;
    __T.play(); let most = 0, low = 1e9; const t1 = __T.time; while (L.stage === 'cheer') { __T.step(); const s = L.signs.all.filter((x) => x.sweet === 'merry' && x.st > 0.1); most = Math.max(most, s.length); for (const x of s) low = Math.min(low, x.at.y - x.y); } o.most = most; o.low = low; o.cheer = __T.time - t1;
    __T.step(4); o.left = L.signs.all.filter((x) => x.sweet === 'merry').length; return o;
  }, at('numbers', 'make100'));
  ok('what was found stands on the card, long enough to be read', f.card === f.sum && f.stood >= 1.3, `"${f.card}" for ${f.stood.toFixed(1)} s`);
  ok('at the end of a round the sweets jump for joy, and are gone when it goes on', f.most >= 10 && f.left === 0 && f.low > -0.4 && f.cheer >= 2.8, `${f.most} of them, ${f.cheer.toFixed(1)} s`);
  const quick = await T((list) => { const L = __EMEEM__.learn, t = [0, 0]; for (const all of [0, 1]) for (const [k, s] of list) { __T.at(k, s); L.start(k, 'forest'); const r = __T.play(all ? () => false : () => true); t[all] += r.time / r.asked.length; } return t; }, [['numbers', at('numbers', 'plus100')], ['words', at('words', 'spell')], ['words', at('words', 'opposite')]]);
  ok('running into everything takes far longer than looking first', quick[1] > quick[0] * 1.8, `${(quick[1] / 3).toFixed(1)} s a question against ${(quick[0] / 3).toFixed(1)}`);
}

/* ------------------------------------------------------------- being caught */
if (doing('caught')) {
  console.log('== he has you ==');
  const r = await T((step) => {
    const E = __EMEEM__, S = E.state, L = E.learn, m = S.monster, p = S.player.pos, o = { fast: 0, near: 1e9 };
    __T.at('numbers', step); L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); o.first = m.distanceToPlayer;
    const q = L.view.q, v = { x: 0, z: 0 };
    __T.watch = () => { const s = Math.hypot(m.vel.x, m.vel.z); if (m.stunT <= 0 && m.distanceToPlayer < 20) o.fast = Math.max(o.fast, s); o.prox = Math.max(o.prox || 0, m.proximity); };
    __T.halt(); const n = L.core.round.caught; __T.step(3); o.came = __T.until(() => L.core.round.caught > n, 1200); o.say = L.view.say;
    __T.step(6); o.phase = S.phase; o.shield = S.power.shield; __T.step(24); o.d = m.distanceToPlayer; o.stun = m.stunT; o.dead = document.querySelector('.emhud-dead') && !document.querySelector('.emhud-dead').closest('.emhud-off'); o.same = L.view.q === q;
    const at = [m.pos.x, m.pos.z]; __T.step(90); o.sat = Math.hypot(m.pos.x - at[0], m.pos.z - at[1]); __T.watch = () => {};
    const e = __T.play(); o.end = e.stage; o.brave = e.brave; return o;
  }, at('numbers', 'plus100'));
  ok('he begins well off', r.first >= 20, `${r.first.toFixed(0)} m`);
  ok('he walks slower than you run', r.fast < 7.2 * 0.6, `${r.fast.toFixed(1)} m/s, you 7.2`);
  ok('caught is not the end: no game over, the same question, the hand is free', r.came && r.phase === 'playing' && !r.dead && r.same && r.say === 'Wriggle free!' && r.shield === 0);
  ok('he sits there for more than three seconds', r.stun + 1 > 3 && r.sat < 1 && r.d > 3.5, `${r.d.toFixed(1)} m off, ${(r.stun + 1).toFixed(1)} s, moved ${r.sat.toFixed(2)} m in three seconds`);
  ok('never a wide-eyed face close by', r.prox <= 0.31, r.prox.toFixed(2));
  ok('the round goes on to its end, and that was brave', r.end === 'cheer' && r.brave.includes('caught'), String(r.brave));
}

/* ------------------------------------------------------------------ his time */
if (doing('time')) {
  console.log('== how long he lets somebody stand there and think ==');
  const off = [], rows = [];
  for (const { kind, i, id, grade, think } of part(ALL)) {
    const r = await T(([kind, i, ask, place]) => {
      const E = __EMEEM__, S = E.state, L = E.learn; __T.halt(); __T.at(kind, i); __T.only(ask, ask); L.start(kind, place);
      // From the moment the question can be answered: what has to be remembered has been looked at by then.
      const begun = () => __T.until(() => L.stage === 'ready' || L.stage === 'play', 600), had = () => { const n = L.core.round.caught, t = __T.time; __T.until(() => L.core.round.caught > n, 1500); return __T.time - t; };
      begun(); const ids = [L.view.q.id], first = had(), again = had();
      // The same again for a question that comes after a right answer, when he starts from where he was thrown.
      __T.until(() => L.stage === 'play'); const q = L.view.q; for (let k = 0; k < 900 && L.view.q === q && L.stage !== 'cheer'; k++) { if (L.stage === 'play') __T.fetch(L.fits()[0]); else __T.step(); } begun(); ids.push(L.view.q && L.view.q.id); const after = L.view.q && L.view.q !== q ? had() : 0;
      __T.only(); return { first, again, after, other: ids.filter((x) => x !== ask) };
    }, [kind, i, STEPS[kind][i].pool[3 % STEPS[kind][i].pool.length], ['forest', 'beach', 'city'][i % 3]]);
    rows.push(`grade ${grade} ${kind} ${id}: ${think} s set, ${r.first.toFixed(1)} s, after a right answer ${r.after.toFixed(1)} s, and once he has had you ${r.again.toFixed(1)} s`);
    console.log(`        ${rows[rows.length - 1]}`);
    for (const [v, want, what] of [[r.first, think, 'first'], [r.after, think, 'after one'], [r.again, think * 4 / 3, 'again']]) if (Math.abs(v - want) > 1.5) off.push(`${id} ${what}: ${v.toFixed(1)} for ${want.toFixed(1)}`);
    if (r.other.length) off.push(`${id}: ${r.other.join(', ')} was asked instead`);
  }
  ok('in every step he is there within a second and a half of when he should be', !off.length, `${rows.length} steps ${off.join('; ')}`);
}
if (doing('walk')) {
  console.log('== three quarters of that to think, and then at a walk to the right one ==');
  const late = []; let n = 0, close = 1e9;
  const some = part(['plus100', 'clock', 'times10', 'round', 'most', 'sums3', 'divide2', 'factors', 'moves', 'spell', 'sound', 'strong', 'hard', 'mem5', 'back4'].map((id) => ALL.find((s) => s.id === id)));
  for (const place of ['forest', 'beach', 'city']) for (const { kind, i, id, think } of some) {
    const r = await T(([kind, i, ask, place, think]) => {
      const E = __EMEEM__, S = E.state, L = E.learn; __T.halt(); __T.at(kind, i); __T.only(ask, ask); L.start(kind, place); __T.until(() => L.stage === 'ready' || L.stage === 'play', 600); __T.only();
      const q = L.view.q, t0 = __T.time, n = L.core.round.caught; __T.until(() => __T.time - t0 >= think * 0.75, 900);
      // Five metres a second, which is two thirds of a run. Every stone of the question, one after the other.
      const p = S.player; let near = 1e9; const was = __T.watch; __T.watch = () => { const v = Math.hypot(p.vel.x, p.vel.z); if (v > 5) { p.vel.x *= 5 / v; p.vel.z *= 5 / v; } near = Math.min(near, S.monster.distanceToPlayer); };
      for (let k = 0; k < 20 && !q.done; k++) { if (L.stage !== 'play') { __T.step(); continue; } __T.fetch(L.fits()[0]); }
      __T.watch = was; return { had: L.core.round.caught - n, done: q.done, near, misses: q.misses, t: __T.time - t0 };
    }, [kind, i, STEPS[kind][i].pool[5 % STEPS[kind][i].pool.length], place, think]);
    n++; close = Math.min(close, r.near); if (r.had || !r.done) late.push(`${id} in the ${place}: ${r.had ? 'he had them' : 'did not get there'} (${r.t.toFixed(1)} s, ${r.misses} by mistake)`);
  }
  ok('gets there every time, in all three places', !late.length, `${n} questions, he came no nearer than ${close.toFixed(1)} m ${late.join('; ')}`);
}

/* ------------------------------------------------------------- big enough? */
if (doing('signs')) {
  console.log('== can they be read? ==');
  let pair = '', least = 1e9, worst = '', hid = 0, close = 1e9, n = 0, under = 0;
  // By the height of what is written: a figure in a fraction by its own, a picture of a key by its longer side.
  const word = [1e9, ''], fig = [1e9, ''];
  const plan = part([['forest', 'numbers', 'sums3'], ['beach', 'words', 'past'], ['city', 'numbers', 'clock'], ['forest', 'remember', 'mem6'], ['beach', 'numbers', 'alike'], ['city', 'words', 'chunks'], ['forest', 'words', 'roots'], ['beach', 'numbers', 'factors'], ['city', 'numbers', 'decimals'], ['forest', 'words', 'same']]);
  for (const [place, kind, id] of plan) {
    const r = await T(([place, kind, step, rounds]) => {
      const E = __EMEEM__, L = E.learn, o = { n: 0, list: [], out: [], under: [], gap: 1e9, pair: '', most: 0, long: 0 };
      for (let k = 0; k < rounds; k++) {
        __T.begin(kind, step, place); __T.step(26); const s = __T.looked(); o.n += s.n; o.out.push(...s.out); o.under.push(...s.under); if (s.gap < o.gap) { o.gap = s.gap; o.pair = `${s.pair} of ${s.n} in ${L.placeName()}`; }
        if (L.view.q.dress.sort === 'long') o.long = Math.max(o.long, s.n);
        for (const l of L.lying) { const g = L.signs.find(l.key), b = __T.box(g), d = Math.hypot(l.x - E.state.player.pos.x, l.z - E.state.player.pos.z); o.list.push([l.text, (/^[A-Z][a-z]/.test(l.text) ? Math.max(b.ink, b.w * 1.3) : g.em * g.k / g.tall * b.ink) * (d + 5.4) / 15.4, kind]); }
      }
      return o;
    }, [place, kind, at(kind, id), 4]);
    n += r.n; hid += r.out.length; under += r.under.length; if (r.gap < close) { close = r.gap; pair = r.pair; } worst = Math.max(worst || 0, r.long);
    for (const [t, h, k] of r.list) { const to = k === 'words' ? word : fig; if (h < to[0]) { to[0] = h; to[1] = t; } }
    if (r.out.length || r.under.length) console.log(`        ${place} ${id}: out ${r.out.join(' ')} under ${r.under.join(' ')}`);
  }
  ok('every one of them in the picture when they have come up', hid === 0, `${n} signs, ${hid} not`);
  ok('none of them under the card, his picture or your thumbs', under === 0, `${under} of ${n}`);
  ok('none of them in front of another', close > 0.97, `the nearest two: ${pair}, ${(close * 100).toFixed(0)}% of the room they need`);
  ok('never more than six long ones at a time', worst <= 6, String(worst));
  ok('ten metres in front of the hand a figure is 26 dots high and a letter 18', (fig[0] >= 25.9 || fig[0] > 1e8) && (word[0] >= 17.9 || word[0] > 1e8), `least ${fig[0] < 1e8 ? `${fig[0].toFixed(1)} "${fig[1]}"` : ''} ${word[0] < 1e8 ? `and ${word[0].toFixed(1)} "${word[1]}"` : ''}`);
  const size = await T(() => { const L = __EMEEM__.learn; let low = 9, what = ''; for (const t of [...Array(100).keys()].map(String).concat([...'abcdefghijklmnopqrstuvwxyz'])) { const s = L.signs.find(L.signs.put(t, 0, 0)), d = s.tall / s.em > 1.1 ? s.em * 1.02 : s.tall / s.em < 0.9 ? 9 : s.tall; if (d < low) { low = d; what = t; } } L.signs.clear(true); return [low, what]; });
  ok('0 to 99 and every tall letter are written equally large', size[0] >= 1.44, `least ${size[0].toFixed(2)} m, "${size[1]}"`);
  // And measured in the picture itself: how high is the dark of the sign on its white?
  const box = await T(() => { const E = __EMEEM__, L = E.learn, V = E.ctx.THREE.Vector3; L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); L.signs.clear(true); const p = E.state.player.pos, k = L.signs.put('4', p.x, p.z - 10); __T.watch = () => {}; for (let i = 0; i < 26; i++) { L.lying.length = 0; __T.step(); } __T.step(2, true); const s = L.signs.find(k), m = new V(s.x, s.y + s.half[1] * s.size * 0.95, s.z).project(E.engine.camera); return [(m.x + 1) * 422, (1 - m.y) * 195]; });
  const shot = (await page.screenshot({ clip: { x: Math.round(box[0]) - 24, y: Math.round(box[1]) - 30, width: 48, height: 60 } })).toString('base64');
  const high = await T(async (b64) => { const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode(); const c = document.createElement('canvas'); c.width = 48; c.height = 60; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, 48, 60).data, lum = (x, y) => d[(y * 48 + x) * 4] + d[(y * 48 + x) * 4 + 1] + d[(y * 48 + x) * 4 + 2]; let hi = 0; for (let y = 0; y < 60; y++) for (let x = 8; x < 40; x++) hi = Math.max(hi, lum(x, y)); let a = 60, b = 0; for (let y = 8; y < 52; y++) for (let x = 14; x < 34; x++) if (lum(x, y) < hi * 0.5) { a = Math.min(a, y); b = Math.max(b, y); } return [b - a + 1, Math.round(hi / 3)]; }, shot);
  ok('and so it is in the picture', high[0] >= 25 && high[0] <= 46, `${high[0]} px of dark on white`);
}

/* ------------------------------------------------- does every line go on the card? */
if (doing('cards')) {
  console.log('== every card, with all the help there is ==');
  // Written here and laid out there. Of every kind of question, in every state, the ones with the longest lines.
  const all = new Map(), bare = (h) => h.replace(/<text[^>]*>[^<]*<\/text>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  for (const kind in STEPS) for (const st of STEPS[kind]) for (const id of st.pool) {
    const core = makeLearn({ seed: 5 }); core.room = 1.56; const q = core.question(id), end = q.way === 'sum' ? [String(q.goal - q.total)] : q.want.slice(0, q.need), wrong = q.field.filter((f) => !q.want.includes(f));
    const says = q.way === 'sum' ? ['That makes 105'] : wrong.map((f) => sayOf(q, f)).sort((a, b) => b.length - a.length);
    for (const [how, o, view] of [['plain', {}, {}], ['first help', { hint: 1, misses: 1 }, {}], ['second help', { hint: 2, misses: 2 }, {}], ['found', { done: true, got: end, total: q.goal || 0 }, {}], ...says.filter(Boolean).slice(0, 1).map((say) => ['said', { hint: 1 }, { say }])]) {
      const html = cardOf({ ...q, ...o }, view), key = `${st.id} ${q.what} ${how}`, l = all.get(key) || all.set(key, []).get(key); l.push({ key: `${id}, ${how}`, n: bare(html).length, tall: q.dress.sort === 'tall', html });
    }
  }
  const list = [...all.values()].flatMap((l) => l.sort((a, b) => b.n - a.n).slice(0, 4));
  await T(() => { __EMEEM__.learn.start('numbers', 'forest'); __T.until(() => __EMEEM__.learn.stage === 'play'); });
  for (const [w, h] of [[844, 390], [832, 384], [667, 375], [568, 320], [1000, 360], [1024, 768]]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await T((list) => {
      __T.step(2); const c = document.querySelector('.emln-card'), was = c.innerHTML, off = [], blocks = ['.empz-btn', '.emhud-portframe'].map((q) => document.querySelector(q).getBoundingClientRect()).filter((b) => b.width); let wide = [0, ''], high = [0, ''], tall = [0, ''];
      for (const { key, html, tall: t } of list) {
        c.innerHTML = html; const b = c.getBoundingClientRect(); let out = b.left < 0 ? -b.left : 0;
        for (const x of c.querySelectorAll('*')) { const k = x.getBoundingClientRect(); if (k.width && !x.closest('svg svg')) out = Math.max(out, k.right - b.right, b.left - k.left); }
        if (out > 1) off.push(`${key}: ${Math.round(out)} px too wide`);
        if (blocks.some((k) => b.right > k.left && b.left < k.right && b.bottom > k.top && b.top < k.bottom)) off.push(`${key}: ${Math.round(b.right - Math.min(...blocks.map((k) => k.left)))} px over the button or his picture`);
        if (b.width > wide[0]) wide = [b.width, key]; if (b.bottom > high[0]) high = [b.bottom, key]; if (t && b.bottom > tall[0]) tall = [b.bottom, key];
      }
      c.innerHTML = was; return { off, wide, high, tall };
    }, list);
    const f = ([v, k]) => `${Math.round(v)} (${k})`;
    ok(`${w} x ${h}: every line of ${list.length} cards is on its card, and the card where it belongs`, !r.off.length, `widest ${f(r.wide)}, lowest ${f(r.high)}, over tall stones ${f(r.tall)} ${[...new Set(r.off)].slice(0, 12).join('; ')}${r.off.length > 12 ? ` and ${r.off.length} in all` : ''}`);
  }
  await page.setViewportSize({ width: WIDE, height: HIGH }); await T(() => __T.step(3));
}

/* ------------------------------------------------- other sizes of screen */
if (doing('sizes')) {
  /** The one with the most to say. */
  const longest = (k, id) => STEPS[k][at(k, id)].pool.slice().sort((a, b) => b.length - a.length)[0];
  console.log('== an old small phone, a very wide one, a tablet ==');
  // On the smallest there is not room for seven pictures side by side: there it is five or six, a little further off.
  for (const [w, h] of [[667, 375], [568, 320], [1000, 360], [1024, 768]]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await T((plan) => {
      const L = __EMEEM__.learn, o = { n: 0, out: [], under: [], over: [], gap: 1e9 }; __T.step(3);
      for (const [kind, step, ask] of plan) {
        __T.at(kind, step); __T.only(ask); L.start(kind, 'forest'); __T.only();
        if (kind === 'remember') __T.until(() => L.stage === 'look');
        const card = () => {
          const c = document.querySelector('.emln-card').getBoundingClientRect();
          for (const q of ['.empz-btn', '.emhud-portframe']) { const b = document.querySelector(q).getBoundingClientRect(); if (b.width && c.right > b.left && c.left < b.right && c.bottom > b.top && c.top < b.bottom) o.over.push(`${ask} on ${q}`); }
          for (const x of document.querySelectorAll('.emln-card *')) { const b = x.getBoundingClientRect(); if (b.width && !x.closest('svg svg') && (b.right > c.right + 1 || b.left < c.left - 1)) { o.over.push(`${ask}: ${x.className.baseVal || x.className || x.tagName} sticks out`); break; } }
          if (c.left < 0 || c.right > innerWidth) o.over.push('off the screen');
        };
        card(); __T.until(() => L.stage === 'play'); __T.step(26); card();
        const s = __T.looked(), q = L.view.q; o.n += s.n; o.out.push(...s.out); o.under.push(...s.under); if (s.gap < o.gap) { o.gap = s.gap; o.pair = `${s.pair} of ${s.n}`; }
        // The card with all its help on it, and with what was found.
        for (const h of [1, 2]) { q.hint = h; L.view.rev++; __T.step(1); card(); } q.hint = 0; q.done = true; q.got = q.way === 'sum' ? q.got : q.want.slice(0, q.need); L.view.rev++; __T.step(1); card(); q.done = false; q.got = [];
      }
      return o;
    }, [['numbers', 'sums3'], ['numbers', 'clock'], ['numbers', 'pieces'], ['words', 'past'], ['numbers', 'tops'], ['numbers', 'cubes'], ['remember', 'mem6'], ['words', 'belongs'], ['numbers', 'only']].map(([k, id]) => [k, at(k, id), longest(k, id)]));
    ok(`${w} x ${h}: the card keeps clear of the pause button and of his picture`, !r.over.length, [...new Set(r.over)].slice(0, 4).join(', '));
    ok(`${w} x ${h}: every sign is there to be seen`, !r.out.length && !r.under.length && r.gap > 0.8, `${r.n} signs, the nearest two share ${Math.max(0, 100 - r.gap * 100).toFixed(0)}% of their width (${r.pair})${r.out.length ? `, off the picture: ${r.out.join(' ')}` : ''}${r.under.length ? `, under something: ${r.under.join(' ')}` : ''}`);
  }
  await page.setViewportSize({ width: WIDE, height: HIGH }); await T(() => __T.step(3));
}

/* ------------------------------------------------------ nobody can be stuck */
if (doing('stuck')) {
  console.log('== anybody can play ==');
  const miss = await T((plan) => { const L = __EMEEM__.learn, out = []; for (const [k, s, w] of plan) { __T.at(k, s); L.start(k, w); const r = __T.play(() => false); out.push([r.stage, r.misses, r.lost, r.brave && r.brave.length, /wrong|no!|bad|fail/i.test(r.line)]); } return out; }, [['numbers', at('numbers', 'make100'), 'forest'], ['words', at('words', 'sound'), 'beach'], ['remember', at('remember', 'back4'), 'city']]);
  ok('who takes the wrong one every time still gets to the end, and is thanked for it', miss.every((m) => m[0] === 'cheer' && !m[2] && m[3] > 0 && !m[4]), miss.map((m) => `${m[1]} misses`).join(', '));
  const idle = await T(() => { const S = __EMEEM__.state, L = __EMEEM__.learn; L.start('numbers', 'beach'); __T.halt(); __T.step(30 * 90); return [S.phase, L.stage, L.lying.length, L.core.round.caught]; });
  ok('who does nothing for a minute and a half loses nothing', idle[0] === 'playing' && idle[1] === 'play' && idle[2] > 0, `caught ${idle[3]} times`);
  const wild = await T(() => {
    const E = __EMEEM__, S = E.state, L = E.learn, keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD']; let s = 5, rounds = 0, was = '', none = 0, worst = 0, wet = 0, why = ''; const spent = {}; const places = new Set();
    const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    __T.at('numbers', 1); __T.at('words', 1); L.start('mix', 'forest');
    for (let i = 0; i < 30 * 240; i++) {
      if (i % 90 < 30 && L.lying.length) { const o = L.lying[Math.floor(i / 90) % L.lying.length]; if (o) __T.steer(o.x, o.z); } else if (i % 20 === 0) { __T.halt(); const k = r(); __T.key(keys[k < 0.55 ? 0 : k < 0.72 ? 1 : k < 0.89 ? 3 : 2], true); if (r() < 0.4) __T.key(keys[r() < 0.5 ? 1 : 3], true); if (r() < 0.2) __T.key('Space', true); }
      __T.step(); if (L.stage === 'cheer' && was !== 'cheer') rounds++; was = L.stage; spent[was] = (spent[was] || 0) + 1; places.add(L.placeName());
      none = L.stage === 'play' && !L.lying.some((l) => L.fits().includes(l.text) && Math.hypot(l.x - S.player.pos.x, l.z - S.player.pos.z) < 32) ? none + 1 : 0; worst = Math.max(worst, none);
      if (S.player.boat || S.phase !== 'playing' || (S.player.pos.z < 60 && S.player.pos.z > -600)) { wet++; why = why || `after ${(i / 30).toFixed(0)} s: ${S.player.boat ? 'in a boat, ' : ''}phase ${S.phase}, z ${S.player.pos.z.toFixed(0)}, ${L.stage} in ${L.placeName()}`; }
    }
    __T.halt(); return [rounds, worst / 30, [...places].join(' '), wet, JSON.stringify(spent), L.view.q && L.view.q.id, L.view.q && L.view.q.misses, why];
  });
  ok('who runs about anyhow for four minutes always has what is needed in front of him', wild[1] < 2.5 && wild[3] === 0 && wild[0] > 0, `${wild[0]} rounds, never longer than ${wild[1].toFixed(1)} s without it; ${wild[2]} ${wild[4]} ${wild[5]} ${wild[6]}${wild[3] ? `, and ${wild[3]} frames where nobody should be: ${wild[7]}` : ''}`);
  // Straight for the water from as near to it as a round can be, over and over, whatever is going on.
  const river = await T((plan) => { const E = __EMEEM__, S = E.state, L = E.learn, o = { n: 0, wet: '', least: 1e9 }; for (const [place, key, kind, step] of plan) { __T.begin(kind, step, place); for (let k = 0; k < 2; k++) { const p = S.player.pos; p.z = place === 'forest' ? 74 : -616; const seen = L.stage; __T.key(key, true); __T.until(() => { if (S.player.boat || S.phase !== 'playing' || (p.z < 60 && p.z > -600)) o.wet = o.wet || `${seen}: ${S.player.boat ? 'boat' : ''} ${S.phase} ${p.z.toFixed(0)}`; o.least = Math.min(o.least, place === 'forest' ? p.z - 60 : -600 - p.z); return false; }, 120); __T.halt(); o.n++; if (k === 0) { __T.until(() => L.stage === 'play'); __T.fetch(L.fits()[0]); __T.until(() => L.stage === 'done' || L.stage === 'ready', 90); } } } return o; }, [['forest', 'KeyW', 'numbers', at('numbers', 'facts')], ['beach', 'KeyS', 'numbers', at('numbers', 'facts')], ['forest', 'KeyW', 'remember', 0]]);
  ok('who runs for the water never gets there, whatever is on the card', !river.wet, `${river.n} times, ${river.least.toFixed(1)} m short of it ${river.wet}`);
  const back = await T(() => { const L = __EMEEM__.learn, S = __EMEEM__.state; L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); const q = L.view.q; S.player.pos.z = 40; __T.until(() => L.stage === 'play' && S.player.pos.z > 70, 90); return [S.player.pos.z > 70, L.view.q === q, L.lying.length > 0]; });
  ok('who gets to the lake is taken back into the wood, with the same question', back.every(Boolean));
}

/* --------------------------------------------------------------- the break */
if (doing('break')) {
  console.log('== time for a break ==');
  const r = await T((step) => {
    const E = __EMEEM__, L = E.learn, o = {}; __T.at('numbers', step); L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); L.core.data.played = 20 * 60 + 1; const q = L.view.q; __T.step(60); o.mid = L.stage === 'play' && L.view.q === q;
    const p = __T.play(); o.end = p.stage; o.sleep = __T.until(() => L.stage === 'sleep', 200); o.time = E.state.env.time; o.card = __T.until(() => L.stage === 'card', 400); __T.step(40); __T.step(1, true); o.calls = E.engine.gpu.calls; o.tris = E.engine.gpu.triangles; o.down = 0; E.monster.group.traverse((b) => { if (b.isBone && b.name === 'hips') o.down = Math.abs(b.parent.rotation.z); }); return o;
  }, at('numbers', 'facts'));
  ok('the round is finished first', r.mid && r.end === 'cheer');
  ok('then he lies down and it is evening', r.sleep && r.card && r.time === 'dusk' && r.down > 1.2);
  ok('with him in front of you it is still inside the budget', r.calls < 320 && r.tris < 400000, `${r.calls} draws, ${r.tris} triangles`);
  const txt = (await page.innerText('.emln-rest')).replace(/\s+/g, ' ');
  ok('the card is kind, and asks something for the dinner table', /Break time!/.test(txt) && /Ask at dinner/.test(txt) && !/tomorrow|come back|streak|lose|only \d/i.test(txt), txt);
  // Whatever was practised, and on every screen: all of the card is on it. Of every kind the two with the longest lines.
  const asks = new Map();
  for (const kind in STEPS) for (const st of STEPS[kind]) for (const id of st.pool) { const d = dinnerOf(makeLearn({ seed: 5 }).question(id)), k = id.split(':')[0]; asks.set(k, [...(asks.get(k) || []), d].sort((a, b) => b.ask.length + 9 * (b.shapes || []).length - a.ask.length - 9 * (a.shapes || []).length).slice(0, 2)); }
  for (const [w, h] of [[844, 390], [667, 375], [568, 320], [1000, 360], [1024, 768], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    const off = await T(([asks, ideas]) => {
      const v = __EMEEM__.learn.view, was = v.dinner, off = [];
      asks.forEach((d, i) => {
        v.card = ''; v.rev++; __T.step(1); v.dinner = d; v.idea = i % ideas; v.card = 'break'; v.rev++; __T.step(1);
        const c = document.querySelector('.emln-rest > div'), b = c.getBoundingClientRect(), ask = c.querySelector('.emln-ask').getBoundingClientRect(); let out = Math.max(-b.top, b.bottom - innerHeight, b.right - innerWidth, 0);
        for (const x of c.querySelectorAll('*')) { const k = x.getBoundingClientRect(); if (k.width && !x.closest('svg svg')) out = Math.max(out, k.right - b.right, b.left - k.left, x.closest('.emln-ask') ? Math.max(k.right - ask.right, k.bottom - ask.bottom) : 0); }
        if (out > 1) off.push(`${d.ask} ${(d.shapes || []).length || ''}: ${Math.round(out)} px`);
      });
      v.card = ''; v.rev++; __T.step(1); v.dinner = was; v.card = 'break'; v.rev++; __T.step(1); return off;
    }, [[...asks.values()].flat(), IDEAS.length]);
    ok(`${w} x ${h}: whatever he asks at dinner, all of it is on the card`, !off.length, off.slice(0, 8).join('; '));
  }
  await page.setViewportSize({ width: WIDE, height: HIGH }); await T(() => __T.step(2));
  await page.click('.emln-rest >> text=One more round');
  const s = await T(() => { const L = __EMEEM__.learn; const on = __T.until(() => L.stage === 'play', 200); const p = __T.play(); __T.until(() => L.stage === 'card', 500); __T.step(2); return [on, p.stage, L.view.card, !__EMEEM__.engine.isCinematic()]; });
  const night = (await page.innerText('.emln-rest')).replace(/\s+/g, ' ');
  ok('one more round, and then good night', s[0] && s[1] === 'cheer' && s[2] === 'night' && /Good night!/.test(night) && !/One more/.test(night), night);
  await T(() => { const g = __EMEEM__.engine, set = g.setPortraitRect; g.setPortraitRect = (r) => { window.__face = r; set(r); }; window.__face = 'not asked'; });
  await page.click('.emln-rest >> text=Home'); await T(() => __T.step(12));
  ok('and then the ordinary start card, with no lock on anything', await T(() => !__EMEEM__.learn.on && __EMEEM__.state.phase === 'menu' && !__EMEEM__.learn.core.breakDue()));
  const over = await covered(['.emhud-btns .emhud-btn']);
  ok('and every button of it can be tapped', over.length === 0, over.join(', '));
  await page.tap('.emhud-btn:has-text("Learn")', { timeout: 5000 }).catch(() => {}); ok('Learn opens again', await page.isVisible('.emln-tile')); await page.tap('.emln-x', { timeout: 5000 }).catch(() => {});
  ok('his picture does not stay on it', (await T(() => window.__face)) === null, String(await T(() => window.__face)));
}

/* ---------------------------------------------------------------- the cost */
if (doing('cost')) {
  console.log('== what it costs ==');
  for (const [place, step, ask] of [['forest', at('numbers', 'factors'), 'factors:66'], ['beach', at('numbers', 'tops'), ''], ['city', at('numbers', 'sums3'), '']]) {
    const r = await T(([place, step, ask]) => { const E = __EMEEM__, L = E.learn, g = E.engine.gpu; __T.begin('numbers', step, place, ...(ask ? [ask] : [])); __T.step(25); __T.step(1, true); const a = [g.calls, g.triangles]; L.signs.group.visible = false; __T.step(1, true); const b = [g.calls, g.triangles]; L.signs.group.visible = true; return { n: L.lying.length, calls: a[0], tris: a[1], more: a[0] - b[0], extra: a[1] - b[1] }; }, [place, step, ask]);
    ok(`${place}: inside the budget`, r.calls < 320 && r.tris < 400000, `${r.calls} draws, ${r.tris} triangles; ${r.n} signs are ${r.more} draws and ${r.extra} triangles of it`);
    ok(`${place}: the signs themselves`, r.extra < 12000 && r.more < 6, `${r.more} draws, ${r.extra} triangles`);
  }
  ok('no shader is left to be built when the first signs come up', (await T(() => window.__new)) === 0, String(await T(() => window.__names.join(' | '))));
  const t = await T(() => { const L = __EMEEM__.learn; L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); __T.step(30); const t0 = performance.now(); for (let i = 0; i < 600; i++) L.update(1 / 600); return (performance.now() - t0) / 600; });
  ok('a frame of it is nothing', t < 0.4, `${t.toFixed(3)} ms`);
}

/* ------------------------------------------------- as if it had never been */
if (doing('same')) {
  console.log('== the ordinary game, before and after ==');
  await T(() => { const L = __EMEEM__.learn; if (!L.on) { __T.at('numbers', 0); L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); } __EMEEM__.bus.emit('nav', { to: 'menu' }); __T.step(3); });
  const kept = await T(() => { const L = __EMEEM__.learn, all = () => JSON.stringify(Object.keys(localStorage).filter((k) => k !== 'emeem.learn').sort().map((k) => [k, localStorage.getItem(k)])), was = all(); L.start('numbers', 'forest'); __T.play(); __EMEEM__.bus.emit('nav', { to: 'menu' }); __T.step(3); return [was, all()]; });
  ok('a round of Learn leaves the scores and the levels alone', kept[0] === kept[1], kept[0] === kept[1] ? '' : kept.join('\n        '));
  const after = await T(() => [__T.ordinary(), __T.level()]);
  ok('endless: the same state', before[0].at === after[0].at && after[0].own, before[0].at === after[0].at ? '' : `${before[0].at}\n        ${after[0].at}`);
  ok('endless: the same picture to draw', before[0].calls === after[0].calls && before[0].tris === after[0].tris && before[0].pos.split(',').every((v, i) => Math.abs(v - after[0].pos.split(',')[i]) < 0.1), `${before[0].calls} and ${after[0].calls} draws, ${before[0].tris} and ${after[0].tris} triangles, ${before[0].pos} and ${after[0].pos}`);
  ok('a level: the same', before[1].at === after[1].at && before[1].calls === after[1].calls && before[1].tris === after[1].tris, `${before[1].calls} and ${after[1].calls} draws, ${before[1].tris} and ${after[1].tris} triangles`);
  const straight = await T(() => { const L = __EMEEM__.learn; __EMEEM__.bus.emit('nav', { to: 'menu' }); L.start('numbers', 'beach'); __T.until(() => L.stage === 'play'); __EMEEM__.bus.emit('start'); __T.step(3); return [__EMEEM__.state.mode, L.on, __EMEEM__.state.threat.cap, __EMEEM__.state.spawn.z]; });
  ok('straight from Learn into Endless too', straight.join() === 'endless,false,99,0', straight.join());
  const keys = await T(() => Object.keys(localStorage));
  ok('one key of its own is all it keeps', keys.filter((k) => /learn/i.test(k)).join() === 'emeem.learn', keys.join(' '));
}
/* -------------------------------------------- the owner's list of thirteen */
if (doing('thirteen')) {
  console.log('== what the signs are made of: one thing off, the same moment again ==');
  await page.close();
  const two = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  two.on('pageerror', (e) => errors.push(e.message)); two.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await two.addInitScript(() => { let q = []; window.__held = null; window.requestAnimationFrame = (f) => { q.push(f); window.__held = (t) => { const r = q; q = []; for (const g of r) g(t); }; return 0; }; });
  await two.goto(`${URL}${URL.includes('?') ? '&' : '?'}q=2`, { waitUntil: 'load', timeout: 120000 });
  await two.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 120000, polling: 100 });
  const r = await two.evaluate(async () => {
    const E = window.__EMEEM__, S = E.state, L = E.learn, En = E.engine, R = En.renderer, gl = R.getContext(), M = En.matter, THREE = E.ctx.THREE, draw = En.render, out = {};
    let now = performance.now();
    const step = (n, k = 0) => { for (let i = 0; i < n; i++) { En.render = i >= n - k ? draw : () => {}; now += 1000 / 30; window.__held(now); } En.render = draw; };
    const until = (f) => { for (let i = 0; i < 400 && !f(); i++) step(1); };
    const grab = () => { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return { w, h, b }; };
    const shot = () => { const a = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false; R.setRenderTarget(null); R.render(En.scene, En.camera); R.shadowMap.autoUpdate = a; return grab(); };
    let boxes = [];
    const around = (more = 1.1, down = 1) => { const V = THREE.Vector3; boxes = L.signs.all.filter((o) => o.mode === 'there').map((o) => { const y = o.y + o.half[1] * o.size, a = new V(o.x, y, o.z).project(En.camera), h = o.half[1] * o.size * more / (En.camera.position.distanceTo(new V(o.x, y, o.z))) * 289 * (gl.drawingBufferHeight / 390), w = h * o.half[0] / o.half[1], x = (a.x + 1) / 2 * gl.drawingBufferWidth, z = (a.y + 1) / 2 * gl.drawingBufferHeight; return [x - w, z - h * down, x + w, z + h].map(Math.round); }).filter((b) => b[0] > 0 && b[2] < gl.drawingBufferWidth && b[1] > 0); };
    /** In hundredths: how much of what is in the boxes is not the same. */
    const apart = (a, b, least = 9) => { let n = 0, all = 0; for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * a.w + x) * 4; all++; if (Math.abs(a.b[i] - b.b[i]) + Math.abs(a.b[i + 1] - b.b[i + 1]) + Math.abs(a.b[i + 2] - b.b[i + 2]) > least) n++; } return +(n / all * 100).toFixed(1); };
    const without = (off, back, least) => { const a = shot(); off(); const b = shot(); back(); return apart(a, b, least); };
    const near = (kind, place, at = 3) => { L.core.data.step[kind] = at; L.core.data.due = {}; L.start(kind, place); until(() => L.stage === 'play'); step(26); const o = L.lying.slice().sort((a, b) => b.z - a.z)[0], p = S.player.pos; p.x = o.x + 1.9; p.z = o.z + 2.6; S.player.vel.set(0, 0, 0); S.monster.pos.set(p.x, 0, p.z + 30); En.snapCamera && En.snapCamera(); step(12, 3); };
    L.prepare(); until(() => false || L.view.ready); await new Promise((f) => setTimeout(f, 1500)); step(6, 6);
    near('numbers', 'forest'); around();
    const stone = L.signs.group.children.find((o) => o.isInstancedMesh && o.geometry.attributes.aSign), sweets = L.signs.group.children.find((o) => o.isInstancedMesh && /orb-emeem/.test(o.material.customProgramCacheKey())), foot = L.signs.group.children.find((o) => o !== stone && o !== sweets);
    out.again = without(() => {}, () => {});
    // A surface with one thing taken out of its shader, by name.
    const cut = (mesh, pairs, least) => { const old = mesh.material, m = old.clone(); m.onBeforeCompile = (sh, r2) => { old.onBeforeCompile(sh, r2); for (const [a, b] of pairs) { if (!sh.fragmentShader.includes(a)) throw new Error(`no ${a}`); sh.fragmentShader = sh.fragmentShader.split(a).join(b); } }; m.customProgramCacheKey = () => pairs.map((x) => x.join()).join('|'); const v = without(() => { mesh.material = m; }, () => { mesh.material = old; m.dispose(); }, least); return v; };
    out.noise = cut(stone, [['textureLod( tNoise,', 'quiet('], ['uniform highp sampler2DArray tSign;', 'uniform highp sampler2DArray tSign; vec4 quiet( vec2 p, float l ) { return vec4( 0.5 ); }'], ['0.55 * smoothstep( 0.965', '0.0 * smoothstep( 0.965']], 5);
    out.normal = cut(stone, [['ln + bend * 0.55', 'ln + bend * 0.0'], ['ln.xy -= g * ( 34.0', 'ln.xy -= g * ( 0.0']]);
    out.rough = cut(stone, [['mix( 0.34 + 0.42 * ro.x, 0.17, enamel )', '0.62'], ['gRough = mix( gRough, 0.28, ink );', '']], 6);
    out.occ = cut(stone, [['mix( ro.y, 1.0, max( enamel, 0.4 ) )', '1.0'], ['gOcc *= mix( 0.45, 1.0', 'gOcc *= mix( 1.0, 1.0']], 5);
    around(1.25); out.foot = without(() => { foot.visible = false; }, () => { foot.visible = true; }); around();
    const k = M.uSkyL.value.clone(); out.sky = without(() => M.uSkyL.value.set(0, 0, 0), () => M.uSkyL.value.copy(k));
    { const a = (step(1, 1), shot()); stone.castShadow = false; step(1, 1); const b = shot(); stone.castShadow = true; around(1.5); out.cast = apart(a, b); around(); }
    // He stands in its light for a moment.
    { const o = L.signs.all.find((x) => x.mode === 'there'), q = S.monster.pos.clone(), sun = En.sunDir; S.monster.pos.set(o.x + sun.x * 1.9, 0, o.z + sun.z * 1.9); step(2, 2); const a = shot(); stone.receiveShadow = false; stone.material.needsUpdate = true; const b = shot(); stone.receiveShadow = true; stone.material.needsUpdate = true; out.takes = apart(a, b, 4); S.monster.pos.copy(q); step(2, 1); }
    boxes = L.signs.all.filter((o) => o.sweet === 'sit' && o.mode === 'there').map((o) => { const a = o.at.clone().project(En.camera), q = 13 * gl.drawingBufferHeight / 390, x = (a.x + 1) / 2 * gl.drawingBufferWidth, y = (a.y + 1) / 2 * gl.drawingBufferHeight; return [x - q, y - q * 0.8, x + q, y + q * 0.8].map(Math.round); }).filter((b) => b[0] > 0 && b[2] < gl.drawingBufferWidth);
    out.sugar = cut(sweets, [['( 0.14 + 0.95 * exitK )', '0.0']]);
    // Through the lens, which has a memory: what it does by itself is the yardstick.
    around(); const P = En.lens.post, settle = () => { for (let i = 0; i < 6; i++) En.render(0); return grab(); };
    if (P) { for (let i = 0; i < 10; i++) En.render(0); const a = settle(); out.still = apart(a, settle(), 12); for (const w of ['ao', 'air', 'grade']) { P.on[w] = false; out[w] = apart(a, settle(), 12); P.on[w] = true; } }
    // Who moves: the signs are known to the picture that is kept from frame to frame.
    const U = P && P.upscaler; if (U && U.motion) {
      near('numbers', 'beach'); around(0.7); S.player.vel.set(0, 0, 0); const o = L.lying[0]; L.signs.sink(o.key); step(3, 3);
      const t = U.motion.target, px = new Uint16Array(t.width * t.height * 4); R.readRenderTargetPixels(t, 0, 0, t.width, t.height, px); R.setRenderTarget(null); let n = 0, all = 0; const f = t.width / gl.drawingBufferWidth;
      for (const [x0, y0, x1, y1] of boxes) for (let y = Math.round(y0 * f); y < y1 * f; y++) for (let x = Math.round(x0 * f); x < x1 * f; x++) { all++; if (THREE.DataUtils.fromHalfFloat(px[(y * t.width + x) * 4 + 3]) > 0.5) n++; } out.moved = Math.round(n / all * 100);
      // And running past them: nearer to the best the scene can look than the small picture stretched, or not?
      near('numbers', 'city'); for (const w of ['ao', 'air', 'glow', 'grade', 'film']) P.on[w] = false; const key = (d) => window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: 'KeyS', key: 'KeyS', bubbles: true })); S.player.pos.z += 1; key(true); step(20, 12); const up = grab(); key(false); P.on.stretch = true; P.on.sharpen = false; En.render(0); const plain = grab(); const W = up.w, H = up.h, tt = new THREE.WebGLRenderTarget(W * 3, H * 3, { colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' }); tt.isXRRenderTarget = true; R.setRenderTarget(tt); R.render(En.scene, En.camera); const big = new Uint8Array(W * H * 36); R.readRenderTargetPixels(tt, 0, 0, W * 3, H * 3, big); R.setRenderTarget(null); tt.dispose();
      around(0.95); const like = (a) => { let e = 0, c = 0; for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let q = 0; q < 3; q++) { let v = 0; for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) v += big[((y * 3 + j) * W * 3 + x * 3 + i) * 4 + q]; const d = a.b[(y * W + x) * 4 + q] - v / 9; e += d * d; c++; } return 10 * Math.log10(65025 / (e / c)); };
      out.up = like(up); out.plain = like(plain); Object.assign(P.on, { ao: true, air: true, glow: true, grade: true, film: true, stretch: false, sharpen: true });
    }
    // A puddle in the street, with a sign on the far side of it.
    L.start('numbers', 'city'); until(() => L.stage === 'play'); step(4); const at = S.player.pos; let best = null;
    for (let i = 0; i < 4000 && !best; i++) { const x = at.x + ((i * 37) % 400) / 10 - 20, z = at.z - 30 + ((i * 53) % 600) / 10; if (E.world.puddleAt ? E.world.puddleAt(x, z) : false) best = [x, z]; }
    out.mirror = 0; for (let g = 0; g < 6; g++) { step(20, 2); for (let i = 0; i < 4; i++) { around(1, 2.6); } const v = without(() => { M.uMirrorOn.value = 0; }, () => { M.uMirrorOn.value = 1; }); out.mirror = Math.max(out.mirror, v); if (v > 1) { const a = shot(); L.signs.group.visible = false; En.render(0); L.signs.group.visible = true; const b = shot(); out.inMirror = apart(a, b); break; } S.player.pos.x += 9; step(2); L.start('numbers', 'city'); until(() => L.stage === 'play'); }
    // The ground that comes up with it.
    near('numbers', 'beach'); around(1.4); { const o = L.lying.slice().sort((a, b) => b.z - a.z)[0]; L.signs.sink(o.key); step(5, 1); const puffs = En.scene.getObjectByName('puffs'); out.dusty = `${puffs.visible} ${boxes.length} ${o.text} ${(S.player.pos.x - o.x).toFixed(1)} ${(S.player.pos.z - o.z).toFixed(1)}`; out.dust = puffs.visible ? without(() => { puffs.visible = false; }, () => { puffs.visible = true; }, 4) : 0; }
    return out;
  });
  const has = (label, v, least, of = '% of it changes') => ok(label, v >= least, `${v}${of}`);
  ok('the same twice is the same', r.again === 0, `${r.again}%`);
  has(' 1 procedural noise: veins and grain', r.noise, 2); has(' 2 normal map: the stone and the cut', r.normal, 8); has(' 3 roughness map', r.rough, 5);
  has(' 4 occlusion: in the stone', r.occ, 2); has('   and where it stands', r.foot, 1); has(' 5 the sky of the place, as light and mirrored', r.sky, 20);
  has(' 6 shadows: it throws one', r.cast, 1); has('   and takes them', r.takes, 1); has(' 7 it stands upside down in the puddles', r.inMirror || 0, 0.5);
  has(' 8 light goes through the orb', r.sugar, 8); ok(' 9 a little of the ground comes up with it', r.dust >= 1, `${r.dust}% of it changes, ${r.dusty}`); has('10 misty light', r.air, Math.max(3, r.still * 1.5)); has('   contact shade', r.ao, Math.max(1, r.still)); has('11 the grade', r.grade, Math.max(10, r.still * 2));
  ok('12 and 13: the signs are followed from frame to frame', r.moved > 60, `${r.moved}% of them`);
  ok('   and while you run past they are truer than the small picture stretched', r.up > r.plain, `${r.up && r.up.toFixed(2)} dB against ${r.plain && r.plain.toFixed(2)}`);
}
ok('nothing was asked of anybody else', asked.length === 0, asked.slice(0, 3).join(' '));
ok('console clean', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n- ${fails.join('\n- ')}` : '\nall passed');
process.exit(fails.length ? 1 : 0);
