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
 * Usage: node tools/learn.mjs [--url http://127.0.0.1:4199/] [--q 1] [--only door,rounds,over,caught,break,signs,stuck,same,cost]
 */
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';

const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : ''; };
const URL = arg('--url') || 'http://127.0.0.1:4199/', Q = arg('--q') || '1';
const ONLY = arg('--only') ? arg('--only').split(',') : null;
const doing = (name) => !ONLY || ONLY.includes(name);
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
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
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
      const got = () => L.view.q.got.length + L.view.q.misses, was = got(), q = L.view.q;
      const fine = T.until(() => {
        if (L.view.q !== q || got() !== was || L.stage !== 'play') return true;
        const p = S.player.pos, o = L.lying.filter((l) => l.text === text).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
        // Round the others, as anybody would.
        if (o) { const w = L.lying.find((l) => l !== o && l.text !== text && Math.hypot(l.x - p.x, l.z - p.z) < 3.4 && (l.x - p.x) * (o.x - p.x) + (l.z - p.z) * (o.z - p.z) > 0); if (w) { const sx = (w.x - p.x) * (o.z - p.z) - (w.z - p.z) * (o.x - p.x) > 0 ? 1 : -1, d = Math.hypot(o.x - p.x, o.z - p.z) || 1; T.steer(p.x - sx * (o.z - p.z) / d * -4 * -1 + (o.x - p.x) / d * 2, p.z + sx * (o.x - p.x) / d * -4 * -1 + (o.z - p.z) / d * 2); } else T.steer(o.x, o.z); } else T.halt();
        return false;
      }, 600);
      T.halt();
      return fine;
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
        if (!T.fetch(!knows() && no.length ? no[0] : L.lying.find((l) => fit.includes(l.text)).text)) { r.slow++; if (r.slow > 2) { r.lost = `cannot get at it, ${q.id}`; break; } }
        r.misses += q.misses - m;
      }
      r.time = T.time - t0; r.stage = L.stage; r.brave = L.view.cheer && L.view.cheer.brave.slice(); r.line = L.view.cheer && L.view.cheer.line;
      return r;
    },
    /** Puts somebody at a step without the first short round. */
    at(kind, step) { L.core.data.step[kind] = step; L.core.data.placed[kind] = true; },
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
      const at = T.state(), own = E.monster.fixedUpdate; T.step(20); T.step(1, true);
      const g = E.engine.gpu, r = { at, own: !T.own || T.own === own, calls: g.calls, tris: g.triangles, emeems: E.emeems.group.children.filter((c) => c.visible).length, pos: [S.player.pos.x, S.player.pos.z, S.monster.pos.x, S.monster.pos.z].map((v) => v.toFixed(3)).join() };
      T.own = own; T.unseeded(); return r;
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
  await page.click('.emln-door'); await page.waitForTimeout(300);
  ok('a tap does not open the parents\' door', !(await page.isVisible('.emln-parents')));
  const d = await page.locator('.emln-door').boundingBox();
  await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2); await page.mouse.down(); await page.waitForTimeout(1300); await page.mouse.up(); await page.waitForTimeout(1000);
  ok('nor does a second of holding', !(await page.isVisible('.emln-parents')));
  await page.mouse.down(); await page.waitForTimeout(2250); await page.mouse.up();
  ok('two seconds do', await page.isVisible('.emln-parents'));
  const txt = await page.innerText('.emln-parents');
  ok('it says how long, how it goes, and that nothing is sent', /Minutes of play/.test(txt) && /Make 10/.test(txt) && /on this phone only/.test(txt) && /Start over/.test(txt));
  await page.click('.emln-mins button:has-text("10")');
  ok('the time a parent sets is kept', await T(() => JSON.parse(localStorage.getItem('emeem.learn')).minutes === 10));
  await page.click('.emln-mins button:has-text("20")');
  await page.click('.emln-parents >> text=Start over'); ok('starting over asks first', await T(() => /Forget everything/.test(document.querySelector('.emln-parents').innerText)));
  await page.click('.emln-parents >> text=Close');
}
await page.click('.emln-tile[data-kind=numbers]');
ok('a tap on a picture and the round is on', await T(() => { const L = __EMEEM__.learn, n = __EMEEM__.engine.renderer.info.programs.length; __T.until(() => L.stage === 'play', 120); __T.step(25, false); __T.step(1, true); window.__new = __EMEEM__.engine.renderer.info.programs.length - n; window.__names = __EMEEM__.engine.renderer.info.programs.slice(n).map((p) => p.name + ' ' + p.cacheKey.slice(0, 60)); return L.on && __EMEEM__.state.mode === 'learn' && __EMEEM__.state.phase === 'playing' && L.lying.length > 0; }));

/* --------------------------------------------------------------- the rounds */
if (doing('rounds')) {
  console.log('== a round of every kind, in every place ==');
  const plan = [['numbers', 0, 'forest'], ['numbers', 1, 'beach'], ['numbers', 3, 'city'], ['numbers', 4, 'forest'], ['numbers', 6, 'beach'], ['numbers', 7, 'city'], ['numbers', 9, 'forest'], ['words', 0, 'beach'], ['words', 2, 'city'], ['words', 3, 'forest'], ['remember', 0, 'beach'], ['remember', 2, 'city']];
  for (const [kind, step, place] of plan) {
    const r = await T(([kind, step, place]) => { const L = __EMEEM__.learn; __T.at(kind, step); L.start(kind, place); __T.until(() => L.stage === 'play'); const where = L.placeName(); __T.seen = new Set(); return { ...__T.play(), where }; }, [kind, step, place]);
    ok(`${kind}, step ${step + 1}, ${place}`, r.stage === 'cheer' && !r.lost && r.where === place, `${r.asked.join(' ')} in ${r.time.toFixed(0)} s${r.misses ? `, ${r.misses} touched by mistake` : ''}${r.lost ? `, LOST: ${r.lost}` : ''}`);
  }
  const m = await T(() => { const L = __EMEEM__.learn, kinds = []; for (const k of ['numbers', 'words']) __T.at(k, 1); L.start('mix', 'forest'); for (let i = 0; i < 4; i++) { __T.until(() => L.stage === 'play'); const r = __T.play(); kinds.push(r.kind); __T.until(() => L.stage !== 'cheer'); } return kinds; });
  ok('mix: a round of each in turn', new Set(m.slice(0, 3)).size === 3 && m[3] === m[0], m.join(' '));
}

/* ---------------------------------------------------------------- too much */
if (doing('over')) {
  console.log('== too much, and put right ==');
  const r = await T(() => {
    const E = __EMEEM__, L = E.learn, o = {}; let hops = 0;
    __T.at('numbers', 3); L.start('numbers', 'forest');
    for (let k = 0; k < 12; k++) {
      __T.until(() => L.stage === 'play'); const q = L.view.q, big = L.lying.find((l) => +l.text + q.total > q.goal);
      if (!big) { __T.fetch(L.fits()[0]); continue; }
      o.was = q.total; o.sign = big.text; __T.fetch(big.text); o.say = L.view.say; o.total = q.total; o.card = document.querySelector('.emln-top').innerText; o.misses = q.misses;
      __T.until(() => L.lying.some((l) => l.text === o.sign), 40); o.back = L.lying.some((l) => l.text === o.sign);
      for (let i = 0; i < 40; i++) { __T.step(); if (L.signs.all.some((s) => s.sweet === 'over')) hops++; } o.hops = hops;
      break;
    }
    const rest = __T.play(); o.end = rest.stage; o.brave = rest.brave; o.line = rest.line; return o;
  });
  ok('it says what it is', r.say === `That is ${r.was + +r.sign}` && r.card.includes(r.say), `${r.was} and ${r.sign}: "${r.say}"`);
  ok('nothing is taken away, and the last one hops out again on to the grass', r.total === r.was && r.back && r.hops > 5);
  ok('the round goes on to its end, and going on was brave', r.end === 'cheer' && r.brave.includes('again'), `"${r.line}" ${r.brave}`);
}

/* ------------------------------------------------------------- being caught */
if (doing('caught')) {
  console.log('== he has you ==');
  const r = await T(() => {
    const E = __EMEEM__, S = E.state, L = E.learn, m = S.monster, p = S.player.pos, o = { fast: 0, near: 1e9 };
    __T.at('numbers', 3); L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); o.first = m.distanceToPlayer;
    const q = L.view.q, v = { x: 0, z: 0 };
    __T.watch = () => { const s = Math.hypot(m.vel.x, m.vel.z); if (m.stunT <= 0 && m.distanceToPlayer < 20) o.fast = Math.max(o.fast, s); o.prox = Math.max(o.prox || 0, m.proximity); };
    __T.halt(); const n = L.core.round.caught; __T.step(3); o.came = __T.until(() => L.core.round.caught > n, 1200); o.say = L.view.say;
    __T.step(6); o.phase = S.phase; o.shield = S.power.shield; __T.step(24); o.d = m.distanceToPlayer; o.stun = m.stunT; o.dead = document.querySelector('.emhud-dead') && !document.querySelector('.emhud-dead').closest('.emhud-off'); o.same = L.view.q === q;
    const at = [m.pos.x, m.pos.z]; __T.step(90); o.sat = Math.hypot(m.pos.x - at[0], m.pos.z - at[1]); __T.watch = () => {};
    const e = __T.play(); o.end = e.stage; o.brave = e.brave; return o;
  });
  ok('he begins well off', r.first >= 20, `${r.first.toFixed(0)} m`);
  ok('he walks slower than you run', r.fast < 7.2 * 0.6, `${r.fast.toFixed(1)} m/s, you 7.2`);
  ok('caught is not the end: no game over, the same question, the hand is free', r.came && r.phase === 'playing' && !r.dead && r.same && r.say === 'Wriggle free!' && r.shield === 0);
  ok('he sits there for some seconds', r.stun > 3 && r.sat < 1 && r.d > 3.5, `${r.d.toFixed(1)} m off, moved ${r.sat.toFixed(2)} m in three seconds`);
  ok('never a wide-eyed face close by', r.prox <= 0.31, r.prox.toFixed(2));
  ok('the round goes on to its end, and that was brave', r.end === 'cheer' && r.brave.includes('caught'), String(r.brave));
}

/* ------------------------------------------------------------- big enough? */
if (doing('signs')) {
  console.log('== can they be read? ==');
  let pair = '', least = 1e9, worst = '', hid = 0, close = 1e9, n = 0, under = 0;
  // Numbers and letters by their height, a picture of a key by its longer side.
  for (const [place, kind, step] of [['forest', 'numbers', 3], ['beach', 'words', 1], ['city', 'numbers', 8], ['forest', 'remember', 2], ['beach', 'numbers', 9], ['city', 'words', 2]]) {
    const r = await T(([place, kind, step]) => {
      const E = __EMEEM__, L = E.learn, V = E.ctx.THREE.Vector3, c = E.engine.camera, out = { h: 1e9, what: '', n: 0, hid: 0, gap: 1e9, under: 0 };
      for (let k = 0; k < 5; k++) {
        __T.at(kind, step); L.start(kind, place); __T.until(() => L.stage === 'play'); __T.step(26);
        const pad = [...document.querySelectorAll('.emtc-btn, .emhud-port, .emln-card')].map((b) => b.getBoundingClientRect()).filter((b) => b.width);
        const seen = L.lying.map((o) => { const s = L.signs.find(o.key), mid = new V(s.x, s.y + s.half[1] * s.size * 0.93, s.z), h = s.tall * s.size * 0.5, a = mid.clone().setY(mid.y + h).project(c), b = mid.clone().setY(mid.y - h).project(c), m = mid.clone().project(c), e = mid.clone().setX(mid.x + s.half[0] * s.size).project(c); return { t: o.text, shape: o.text.length > 2, x: (m.x + 1) * 422, y: (1 - m.y) * 195, h: (a.y - b.y) * 195, w: (e.x - m.x) * 422, d: Math.hypot(o.x - E.state.player.pos.x, o.z - E.state.player.pos.z) }; });
        for (const s of seen) {
          out.n++; const at10 = (s.shape ? Math.max(s.h, s.w * 1.3) : s.h) * (s.d + 5.4) / 15.4; if (at10 < out.h) { out.h = at10; out.what = s.t; }
          if (s.x - s.w < 0 || s.x + s.w > 844 || s.y < 100) out.hid++;
          if (pad.some((b) => s.x + s.w * 0.6 > b.left && s.x - s.w * 0.6 < b.right && s.y + s.h * 0.4 > b.top && s.y - s.h * 0.4 < b.bottom)) out.under++;
          for (const t of seen) if (t !== s) { const g = Math.abs(t.x - s.x) - (t.w + s.w) * 0.84; if (g < out.gap) { out.gap = g; out.pair = `${s.t} ${t.t} of ${seen.length} in ${L.placeName()}`; } }
        }
      }
      return out;
    }, [place, kind, step]);
    n += r.n; hid += r.hid; under += r.under; if (r.h < least) { least = r.h; worst = r.what; } if (r.gap < close) { close = r.gap; pair = r.pair; }
  }
  ok('every one of them in the picture when they have come up', hid === 0, `${n} signs, ${hid} not`);
  ok('none of them under the card, his picture or your thumbs', under === 0, `${under} of ${n}`);
  ok('none of them in front of another', close > -4, `the nearest two are ${close.toFixed(0)} px apart, ${pair}`);
  ok('as high as a line of large print, ten metres in front of the hand', least >= 26, `${least.toFixed(1)} px, "${worst}"`);
  // And measured in the picture itself: how high is the dark of the sign on its white?
  const box = await T(() => { const E = __EMEEM__, L = E.learn, V = E.ctx.THREE.Vector3; L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); L.signs.clear(true); const p = E.state.player.pos, k = L.signs.put('4', p.x, p.z - 10); __T.watch = () => {}; for (let i = 0; i < 26; i++) { L.lying.length = 0; __T.step(); } __T.step(2, true); const s = L.signs.find(k), m = new V(s.x, s.y + s.half[1] * s.size * 0.93, s.z).project(E.engine.camera); return [(m.x + 1) * 422, (1 - m.y) * 195]; });
  const shot = (await page.screenshot({ clip: { x: Math.round(box[0]) - 24, y: Math.round(box[1]) - 30, width: 48, height: 60 } })).toString('base64');
  const high = await T(async (b64) => { const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode(); const c = document.createElement('canvas'); c.width = 48; c.height = 60; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, 48, 60).data, lum = (x, y) => d[(y * 48 + x) * 4] + d[(y * 48 + x) * 4 + 1] + d[(y * 48 + x) * 4 + 2]; let hi = 0; for (let y = 0; y < 60; y++) for (let x = 8; x < 40; x++) hi = Math.max(hi, lum(x, y)); let a = 60, b = 0; for (let y = 8; y < 52; y++) for (let x = 14; x < 34; x++) if (lum(x, y) < hi * 0.5) { a = Math.min(a, y); b = Math.max(b, y); } return [b - a + 1, Math.round(hi / 3)]; }, shot);
  ok('and so it is in the picture', high[0] >= 25 && high[0] <= 46, `${high[0]} px of dark on white`);
}

/* ------------------------------------------------------ nobody can be stuck */
if (doing('stuck')) {
  console.log('== anybody can play ==');
  const miss = await T(() => { const L = __EMEEM__.learn, out = []; for (const [k, s, w] of [['numbers', 3, 'forest'], ['words', 2, 'beach'], ['remember', 1, 'city']]) { __T.at(k, s); L.start(k, w); const r = __T.play(() => false); out.push([r.stage, r.misses, r.lost, r.brave && r.brave.length, /wrong|no!|bad|fail/i.test(r.line)]); } return out; });
  ok('who takes the wrong one every time still gets to the end, and is thanked for it', miss.every((m) => m[0] === 'cheer' && !m[2] && m[3] > 0 && !m[4]), miss.map((m) => `${m[1]} misses`).join(', '));
  const idle = await T(() => { const S = __EMEEM__.state, L = __EMEEM__.learn; L.start('numbers', 'beach'); __T.halt(); __T.step(30 * 90); return [S.phase, L.stage, L.lying.length, L.core.round.caught]; });
  ok('who does nothing for a minute and a half loses nothing', idle[0] === 'playing' && idle[1] === 'play' && idle[2] > 0, `caught ${idle[3]} times`);
  const wild = await T(() => {
    const E = __EMEEM__, S = E.state, L = E.learn, keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD']; let s = 5, rounds = 0, was = '', none = 0, worst = 0, wet = 0; const spent = {}; const places = new Set();
    const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    __T.at('numbers', 1); L.start('mix', 'forest');
    for (let i = 0; i < 30 * 240; i++) {
      if (i % 90 < 30 && L.lying.length) { const o = L.lying[Math.floor(i / 90) % L.lying.length]; if (o) __T.steer(o.x, o.z); } else if (i % 20 === 0) { __T.halt(); const k = r(); __T.key(keys[k < 0.55 ? 0 : k < 0.72 ? 1 : k < 0.89 ? 3 : 2], true); if (r() < 0.4) __T.key(keys[r() < 0.5 ? 1 : 3], true); if (r() < 0.2) __T.key('Space', true); }
      __T.step(); if (L.stage === 'cheer' && was !== 'cheer') rounds++; was = L.stage; spent[was] = (spent[was] || 0) + 1; places.add(L.placeName());
      none = L.stage === 'play' && !L.lying.some((l) => L.fits().includes(l.text) && Math.hypot(l.x - S.player.pos.x, l.z - S.player.pos.z) < 32) ? none + 1 : 0; worst = Math.max(worst, none);
      if (S.player.boat || S.phase !== 'playing' || (S.player.pos.z < 60 && S.player.pos.z > -600)) wet++;
    }
    __T.halt(); return [rounds, worst / 30, [...places].join(' '), wet, JSON.stringify(spent), L.view.q && L.view.q.id, L.view.q && L.view.q.misses];
  });
  ok('who runs about anyhow for four minutes always has what is needed in front of him', wild[1] < 2.5 && wild[3] === 0 && wild[0] > 0, `${wild[0]} rounds, never longer than ${wild[1].toFixed(1)} s without it; ${wild[2]} ${wild[4]} ${wild[5]} ${wild[6]}`);
  const back = await T(() => { const L = __EMEEM__.learn, S = __EMEEM__.state; L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); const q = L.view.q; S.player.pos.z = 40; __T.until(() => L.stage === 'play' && S.player.pos.z > 70, 90); return [S.player.pos.z > 70, L.view.q === q, L.lying.length > 0]; });
  ok('who gets to the lake is taken back into the wood, with the same question', back.every(Boolean));
}

/* --------------------------------------------------------------- the break */
if (doing('break')) {
  console.log('== time for a break ==');
  const r = await T(() => {
    const E = __EMEEM__, L = E.learn, o = {}; __T.at('numbers', 3); L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); L.core.data.played = 20 * 60 + 1; const q = L.view.q; __T.step(60); o.mid = L.stage === 'play' && L.view.q === q;
    const p = __T.play(); o.end = p.stage; o.sleep = __T.until(() => L.stage === 'sleep', 200); o.time = E.state.env.time; o.card = __T.until(() => L.stage === 'card', 400); __T.step(40); o.down = 0; E.monster.group.traverse((b) => { if (b.isBone && b.name === 'hips') o.down = Math.abs(b.parent.rotation.z); }); return o;
  });
  ok('the round is finished first', r.mid && r.end === 'cheer');
  ok('then he lies down and it is evening', r.sleep && r.card && r.time === 'dusk' && r.down > 1.2);
  const txt = (await page.innerText('.emln-rest')).replace(/\s+/g, ' ');
  ok('the card is kind, and asks something for the dinner table', /Break time!/.test(txt) && /Ask at dinner/.test(txt) && !/tomorrow|come back|streak|lose|only \d/i.test(txt), txt);
  await page.click('.emln-rest >> text=One more round');
  const s = await T(() => { const L = __EMEEM__.learn; const on = __T.until(() => L.stage === 'play', 200); const p = __T.play(); __T.until(() => L.stage === 'card', 500); __T.step(2); return [on, p.stage, L.view.card, !__EMEEM__.engine.isCinematic()]; });
  const night = (await page.innerText('.emln-rest')).replace(/\s+/g, ' ');
  ok('one more round, and then good night', s[0] && s[1] === 'cheer' && s[2] === 'night' && /Good night!/.test(night) && !/One more/.test(night), night);
  await page.click('.emln-rest >> text=Home'); await T(() => __T.step(3));
  ok('and then the ordinary start card, with no lock on anything', await T(() => !__EMEEM__.learn.on && __EMEEM__.state.phase === 'menu' && !__EMEEM__.learn.core.breakDue()));
}

/* ---------------------------------------------------------------- the cost */
if (doing('cost')) {
  console.log('== what it costs ==');
  for (const place of ['forest', 'beach', 'city']) {
    const r = await T((place) => { const E = __EMEEM__, L = E.learn, g = E.engine.gpu; __T.at('numbers', 9); L.start('numbers', place); __T.until(() => L.stage === 'play'); __T.step(25); __T.step(1, true); const a = [g.calls, g.triangles]; L.signs.group.visible = false; __T.step(1, true); const b = [g.calls, g.triangles]; L.signs.group.visible = true; return { n: L.lying.length, calls: a[0], tris: a[1], more: a[0] - b[0], extra: a[1] - b[1] }; }, place);
    ok(`${place}: inside the budget`, r.calls < 320 && r.tris < 400000, `${r.calls} draws, ${r.tris} triangles; ${r.n} signs are ${r.more} draws and ${r.extra} triangles of it`);
    ok(`${place}: the signs themselves`, r.extra < 12000);
  }
  ok('no shader is left to be built when the first signs come up', (await T(() => window.__new)) === 0, String(await T(() => window.__names.join(' | '))));
  const t = await T(() => { const L = __EMEEM__.learn; L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); __T.step(30); const t0 = performance.now(); for (let i = 0; i < 600; i++) L.update(1 / 600); return (performance.now() - t0) / 600; });
  ok('a frame of it is nothing', t < 0.4, `${t.toFixed(3)} ms`);
}

/* ------------------------------------------------- as if it had never been */
if (doing('same')) {
  console.log('== the ordinary game, before and after ==');
  await T(() => { const L = __EMEEM__.learn; if (!L.on) { __T.at('numbers', 3); L.start('numbers', 'forest'); __T.until(() => L.stage === 'play'); } __EMEEM__.bus.emit('nav', { to: 'menu' }); __T.step(3); });
  const after = await T(() => [__T.ordinary(), __T.level()]);
  ok('endless: the same state', before[0].at === after[0].at && after[0].own, before[0].at === after[0].at ? '' : `${before[0].at}\n        ${after[0].at}`);
  ok('endless: the same picture to draw', before[0].calls === after[0].calls && before[0].tris === after[0].tris && before[0].pos.split(',').every((v, i) => Math.abs(v - after[0].pos.split(',')[i]) < 0.1), `${before[0].calls} and ${after[0].calls} draws, ${before[0].tris} and ${after[0].tris} triangles, ${before[0].pos} and ${after[0].pos}`);
  ok('a level: the same', before[1].at === after[1].at && before[1].calls === after[1].calls && before[1].tris === after[1].tris, `${before[1].calls} and ${after[1].calls} draws, ${before[1].tris} and ${after[1].tris} triangles`);
  const straight = await T(() => { const L = __EMEEM__.learn; __EMEEM__.bus.emit('nav', { to: 'menu' }); L.start('numbers', 'beach'); __T.until(() => L.stage === 'play'); __EMEEM__.bus.emit('start'); __T.step(3); return [__EMEEM__.state.mode, L.on, __EMEEM__.state.threat.cap, __EMEEM__.state.spawn.z]; });
  ok('straight from Learn into Endless too', straight.join() === 'endless,false,99,0', straight.join());
  const keys = await T(() => Object.keys(localStorage));
  ok('one key of its own is all it keeps', keys.filter((k) => /learn/i.test(k)).join() === 'emeem.learn', keys.join(' '));
}
ok('nothing was asked of anybody else', asked.length === 0, asked.slice(0, 3).join(' '));
ok('console clean', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n- ${fails.join('\n- ')}` : '\nall passed');
process.exit(fails.length ? 1 : 0);
