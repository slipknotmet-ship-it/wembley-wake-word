/**
 * EMEEM - the three people who live in the world, verified in the real game.
 *
 * What they do takes minutes of play to see, and at software-rendered frame
 * rates a minute of play takes ten. So the page's frame loop is held and handed
 * its clock by this file: every frame is the real frame, with the real
 * simulation in it, but the only ones drawn are the ones something is measured
 * in. All times below are GAME time.
 *
 * You meet them now and then: in the wood, before the beach and in the city. Only
 * the part called `live` waits for that. Everywhere else they are called, and told
 * to stay, because what is looked at there is what they do and not when.
 *
 * The two promises that matter most are checked the hard way. Nobody comes or
 * goes in the picture: after every single frame, whoever has moved further than
 * legs can carry him is asked whether any of him - feet, head, hands, shadow -
 * showed before or shows now, through the real camera, past the real obstacles
 * and through the real fog. And nobody is ever caught: the Protector's own step
 * is taken out and a driver put in its place that goes straight for whoever is
 * nearest, at every size and speed it has.
 *
 * Usage: node tools/friends.mjs [--url http://127.0.0.1:4199/] [--tall] [--fps 30] [--only live,feet,fright,chase,aside,ground,away,cloth,looks,part,play,tread,cost]
 */
import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';

const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : ''; };
const URL = arg('--url') || 'http://127.0.0.1:4199/';
/** How fast the phone is: legs, springs and plans all have to hold at any of them. */
const FPS = +(arg('--fps') || 30);
const ONLY = arg('--only') ? arg('--only').split(',') : null, TALL = process.argv.includes('--tall');
const doing = (name) => !ONLY || ONLY.includes(name);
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
const page = await browser.newPage({ viewport: TALL ? { width: 390, height: 844 } : { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.addInitScript(() => {
  // The game-over card counts up on frames of its own, so there can be two asking.
  let asked = [];
  window.__held = null;
  const all = (now) => { const turn = asked; asked = []; for (const f of turn) f(now); };
  window.requestAnimationFrame = (f) => { asked.push(f); window.__held = all; return 0; };
});
await page.goto(URL + (URL.includes('?') ? '&' : '?') + 'q=1&post=0', { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !!window.__EMEEM__ && !!window.__held, null, { timeout: 120000, polling: 100 });

await page.evaluate((DT) => {
  const E = window.__EMEEM__, S = E.state, M = S.monster, F = E.friends, draw = E.engine.render, own = E.monster.fixedUpdate, v = new E.ctx.THREE.Vector3(), hits = [];
  let now = performance.now();
  const T = window.__T = {
    /** One frame of the game, `dt` later than the last. Not drawn unless asked. */
    step(dt = DT, drawn = false) { E.engine.render = drawn ? draw : () => {}; now += dt * 1000; window.__held(now); E.engine.render = draw; },
    draw, dt: DT,
    key(code, down) { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); },
    /** A fresh run somewhere, standing still, with the Protector kept well away. */
    fresh(x, z, alone) { T.tame(); S.spawn.x = x; S.spawn.z = z; E.startRun(); S.spawn.x = S.spawn.z = 0; T.halt(); T.calm(); if (!alone) F.call(true); },
    calm() { M.pos.set(S.player.pos.x, M.pos.y, S.player.pos.z + 60); M.vel.set(0, 0, 0); },
    wait(n) { for (let k = 0; k < 240 / 30 / DT && E.state.phase === 'playing' && !F.info().on; k++) { T.calm(); T.step(); } for (let k = 0; k < n / 30 / DT; k++) { T.calm(); T.step(); } },
    /** Runs the way a player does: hops what can be hopped (the beach is all
     *  dunes, and they are there to be jumped), steps round what cannot. */
    stuck: 0,
    onward(code = 'KeyW') {
      T.key(code, true); T.stuck = Math.hypot(S.player.vel.x, S.player.vel.z) < 2 ? T.stuck + 1 : 0;
      T.key('Space', T.stuck % 8 > 0 && T.stuck % 8 < 5);
      if (T.stuck > 24) { if (code === 'KeyW' || code === 'KeyS') S.player.pos.x += 1.2; else S.player.pos.z -= 1.2; T.stuck = 0; }
    },
    halt() { for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space']) T.key(c, false); T.stuck = 0; },
    /** A straight line past everything solid and over the top of every dune? */
    clear(x0, y0, z0, x1, y1, z1) {
      const n = Math.max(12, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.4));
      for (let q = 1; q < n; q++) {
        const k = q / n, x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k, z = z0 + (z1 - z0) * k;
        if (E.world.sampleGroundY(x, z) > y || E.world.queryAABB({ x: x - 0.04, y: y - 0.04, z: z - 0.04 }, { x: x + 0.04, y: y + 0.04, z: z + 0.04 }, hits).length) return false;
      }
      return true;
    },
    ndc(x, y, z) { return v.set(x, y, z).project(E.engine.camera); },
    seen(x, y, z) {
      const p = T.ndc(x, y, z), c = E.engine.camera.position;
      return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z <= 1 && T.clear(x, y, z, c.x, c.y, c.z);
    },
    /** Does any of him show? Feet, middle, head, elbows, hands and shadow; and
     *  not when the fog has all but a thirtieth of him. */
    shows(f) {
      const c = E.engine.camera.position, g = E.ctx.scene.fog;
      let t = Math.max(0, Math.min(1, (Math.hypot(f.x - c.x, f.z - c.z) - g.near) / (g.far - g.near))); t = t * t * (3 - 2 * t);
      if (t > 0.965) return false;
      for (const [a, b, e] of [[0, 0.05, 0], [0, 1, 0], [0, 1.9, 0], [0.5, 1, 0], [-0.5, 1, 0], [0.4, 2.1, 0], [-0.4, 2.1, 0], [1.57, 0.05, -1.31], [0.8, 0.05, -0.65]]) if (T.seen(f.x + a, f.y + b, f.z + e)) return true;
      return false;
    },
    away: (f) => Math.hypot(f.x - S.player.pos.x, f.z - S.player.pos.z),
    inSomething(f) { return E.world.queryAABB({ x: f.x - 0.2, y: 0.1, z: f.z - 0.2 }, { x: f.x + 0.2, y: 1.6, z: f.z + 0.2 }, hits).length > 0; },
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
    /** How far its hands reach: further when it swims. */
    reach: () => (E.world.waterAt(M.pos.x, M.pos.z) > 0 ? 2.55 : 1.88) * M.scale,
    /** From now on it goes straight for whoever is nearest, and `solid` says
     *  whether houses stop it. It never does this by itself. */
    hunt(speed, scale, solid) {
      const q = [];
      E.monster.fixedUpdate = (dt) => {
        let t = null, best = 1e9; for (const f of F.info().folk) { const d = Math.hypot(f.x - M.pos.x, f.z - M.pos.z); if (d < best) { best = d; t = f; } }
        const dx = t.x - M.pos.x, dz = t.z - M.pos.z, d = Math.hypot(dx, dz) || 1, k = Math.min(speed * dt, d) / d; let x = M.pos.x + dx * k, z = M.pos.z + dz * k;
        for (let n = 0, R = 0.7 * scale; solid && n < 3; n++) {
          E.world.queryAABB({ x: x - R, y: 0.3, z: z - R }, { x: x + R, y: 1.5, z: z + R }, q); if (!q.length) break;
          const c = q[0], a = x - (c.min.x - R), b = c.max.x + R - x, e = z - (c.min.z - R), f = c.max.z + R - z, m = Math.min(a, b, e, f);
          if (m === a) x -= a + 0.001; else if (m === b) x += b + 0.001; else if (m === e) z -= e + 0.001; else z += f + 0.001;
        }
        M.vel.x = (x - M.pos.x) / dt; M.vel.z = (z - M.pos.z) / dt; M.pos.x = x; M.pos.z = z; M.scale = scale;
      };
    },
    /** It stands where it is put, and does nothing. */
    freeze(scale = 1) { E.monster.fixedUpdate = () => { M.vel.set(0, 0, 0); M.scale = scale; }; },
    tame() { E.monster.fixedUpdate = own; },
    /** A frame in which nothing it does to YOU counts. */
    safe(dt) { deaf = true; T.step(dt); deaf = false; },
  };
  let deaf = false; const emit = E.bus.emit; E.bus.emit = (name, e) => { if (!(deaf && name === 'caught')) emit.call(E.bus, name, e); };
}, 1 / FPS);

const PLACES = [['forest', 0], ['mountain', -165], ['beach', -640], ['city', -345]];

// ------------------------------------------------------------------ now and then
if (doing('live')) {
  console.log('\n== you meet them now and then ==');
  const all = { pops: [], what: [], frames: 0, hit: 0, wet: 0, clutter: '', top: 0 };
  // The whole road, run from the beginning: through the wood, over the falls, up
  // the beach and into the city. And then somebody who is going nowhere, or the
  // wrong way, in each of the places.
  const jobs = [0, 1, 2].map((r) => ['road', 'the whole road', 0, r, 125]);
  for (const [name, z] of PLACES) for (const [how, secs] of [['still', 150], ['stop and go', 60], ['across', 30], ['back', 24]]) jobs.push([how, name, z, jobs.length, secs]);
  for (const [how, name, z, run, secs] of jobs) {
    const r = await page.evaluate(({ how, z, run, secs }) => {
      const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, sky = S.env.weather;
      const o = { frames: 0, pops: [], what: [], hit: 0, wet: 0, clutter: '', top: 0, who: '', met: [], showing: 0, t: 0, falls: 0 };
      S.env.weather = ['clear', 'rain', 'fog'][run % 3]; T.fresh(how === 'road' ? 0 : [-14, 17, 3, -20][run % 4], z, true);
      let was = null, showed = null, deep = [0, 0, 0], hop = [-9, -9, -9], m = null, t = 0;
      for (; t < secs; t += T.dt) {
        if (how === 'road') T.onward(); else if (how === 'across') T.onward(run % 2 ? 'KeyA' : 'KeyD'); else if (how === 'back') T.onward('KeyS'); else if (how === 'stop and go') { if (((t / 7) | 0) % 2) T.halt(); else T.onward(); }
        T.calm(); T.step(); if (S.phase === 'dead' || S.phase === 'won') break;
        if (S.phase === 'falling') o.falls = 1;
        const i = F.info(), show = i.folk.map((f) => f.drawn && T.shows(f)); o.frames++;
        if (i.on && !m) o.met.push(m = { at: t, you: S.player.pos.z, they: i.folk[0].z, near: 99, first: null, waves: [0, 0, 0], secs: 0, place: E.world.biomeNameAt(i.folk[0].x, i.folk[0].z), down: S.player.pos.z - i.folk[0].z });
        if (!i.on && m) { m.gone = t; m = null; }
        let sight = false;
        i.folk.forEach((f, k) => {
          if (was) { const jump = Math.hypot(f.x - was[k].x, f.z - was[k].z) > 1, blink = was[k].drawn !== f.drawn; if ((jump || blink) && (showed[k] || show[k])) o.pops.push(`${f.kind} ${how} at ${t.toFixed(1)} s, ${showed[k] ? 'from' : 'to'} the picture`); }
          if (!i.on) return;
          m.near = Math.min(m.near, T.away(f)); m.waves[k] = f.waves; if (f.mode === 'aside') hop[k] = t; if (t - hop[k] > 1 && f.v > o.top) { o.top = f.v; o.who = `the ${f.kind}, ${f.mode}, ${i.bands[0].mode}, ${how} at ${t.toFixed(1)} s, ${T.away(f).toFixed(0)} m off, ${(t - hop[k]).toFixed(1)} s after a hop, Protector ${f.near.toFixed(0)} m`; }
          if (T.away(f) < 40 && T.seen(f.x, f.y + 1.2, f.z)) { sight = true; if (m.first === null) m.first = t; }
          // (Far behind somebody out on the lake the very ground is put away.)
          if (T.away(f) < 70 && T.inSomething(f)) { o.hit++; if (o.what.length < 3) o.what.push(`${f.kind} ${f.mode} ${how} at ${t.toFixed(1)} s (${f.x.toFixed(1)}, ${f.z.toFixed(1)}) ${f.v.toFixed(1)} m/s`); }
          if (E.world.waterAt(f.x, f.z) > 0 || E.world.inFallsVoid(f.x, f.z, 0)) o.wet++;
          // A long way off a rock may have been put down on him this moment, and
          // he takes a step or two to be out of it: he does not jump.
          if (show[k] && o.frames % 9 === 0) { const c = T.inClutter(f); deep[k] = c ? deep[k] + 9 * T.dt : 0; if (c && (T.away(f) < 40 || deep[k] > 1.5)) o.clutter += ` ${f.kind} in ${c} ${T.away(f).toFixed(0)} m off`; }
        });
        if (sight) { o.showing++; m.secs += T.dt; }
        was = i.folk; showed = show;
      }
      T.halt(); S.env.weather = sky; o.t = t; return o;
    }, { how, z, run, secs });
    all.pops.push(...r.pops.map((p) => name + ': ' + p)); all.what.push(...r.what); all.hit += r.hit; all.wet += r.wet; all.frames += r.frames; if (r.top > all.top) { all.top = r.top; all.who = `${name}: ${r.who}`; } if (r.clutter) all.clutter += ` ${name}:${r.clutter}`;
    const share = r.showing / r.frames, tell = r.met.map((m) => `${m.place} after ${m.at.toFixed(0)} s, ${m.down.toFixed(0)} m ahead, in sight for ${m.secs.toFixed(0)} s, ${m.near.toFixed(0)} m off, waves ${m.waves.join('/')}`).join('; '), say = `${r.met.length} times in ${r.t.toFixed(0)} s (${tell}), in sight ${(share * 100).toFixed(0)}% of the time`;
    if (how === 'road') {
      // The last may have only just been put down when the time is up.
      const real = r.met.filter((m) => m.first !== null);
      ok(`running the whole road (${['clear', 'rain', 'fog'][run % 3]}): in the wood, before the beach and in the city, and nowhere else`, r.falls === 1 && real.length === 3 && real[0].you > -60 && real[1].they < -185 && real[1].they > -235 && real[2].they < -720 && real[2].they > -800 && r.met.length <= 4, say);
      ok('and then they wave, all of them or all but one, and stay behind', real.every((m) => m.waves.filter((n) => n > 0).length >= 2 && m.near < 12 && m.secs > 2 && m.secs < 20), say);
      ok('nobody is near you in the first five seconds, and most of the time there is nobody', r.met.every((m) => m.first === null || m.first > 5) && share < 0.4, say);
    } else if (how === 'still') {
      const gaps = r.met.slice(1).map((m, k) => m.at - r.met[k].gone);
      ok(`${name}, going nowhere: they come by, wave, and go again`, r.met.length >= 1 && r.met.length <= 2 && r.met.some((m) => m.waves.every((n) => n > 0)) && r.met[0].gone < 110 && gaps.every((g) => g > 55) && share < 0.6, say);
    } else console.log(`        ${name}, ${how}: ${say}`);
  }
  ok('nobody is ever put down in the picture, or taken out of it', all.pops.length === 0, all.pops.length ? all.pops.slice(0, 4).join('; ') : `${all.frames} frames looked at`);
  ok('with nothing to be afraid of they walk, and never run', all.top < 2.6, `${all.top.toFixed(1)} m/s at the most (${all.who})`);
  ok('clear of everything solid, of the bushes and of the water', all.hit === 0 && all.wet === 0 && !all.clutter, `${all.hit} frames in something${all.what.length ? ` (${all.what.slice(0, 3).join('; ')})` : ''}, ${all.wet} in the wet,${all.clutter || ' nobody in a rock or a bush'}`);
}

// ------------------------------------------------------------------------ feet
if (doing('feet')) {
  console.log('\n== on their own two feet ==');
  for (const [name, z] of PLACES) {
    const r = await page.evaluate(({ z }) => {
      const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, v = new E.ctx.THREE.Vector3(), who = Object.values(F.people), o = { drift: 0, floor: 0, high: 0, climbed: 0, sandFloor: 0, sandHigh: 0, steps: 0 };
      for (let r = 0; r < 4; r++) {
        T.fresh(r * 14 - 20, z); T.wait(1); const planted = [null, null, null, null, null, null]; let was = F.info().folk;
        for (let k = 0; k < 420; k++) {
          T.calm(); T.step(); const i = F.info();
          // The ball of the foot as DRAWN, from the skeleton, for as long as it is
          // down. (While the heel is landing it is still on its way to the floor.)
          // In a real shoe that joint is in the middle of the foot and not on the
          // sole, so how high it stands is measured off the body: toeY.
          who.forEach((f, w) => {
            // Nobody's legs do twelve metres a second: he has been given a new place, unseen.
            const moved = Math.hypot(i.folk[w].x - was[w].x, i.folk[w].z - was[w].z) > 0.2;
            if (i.folk[w].mode !== 'calm' || moved) { planted[w * 2] = planted[w * 2 + 1] = null; return; }
            f.mesh.updateMatrixWorld(true);
            f.foot.forEach((q, side) => {
              const s = w * 2 + side; v.setFromMatrixPosition(f.bone[side ? 'toeR' : 'toeL'].matrixWorld);
              const up = v.y - f.toeY - E.world.sampleGroundY(v.x, v.z), sand = E.world.sampleGroundY(q.x, q.z), down = !q.air && q.pitch >= 0 && q.py <= 0.001;
              o.climbed = Math.max(o.climbed, sand);
              if (sand > 0.01) { o.sandFloor = Math.min(o.sandFloor, up); if (down) o.sandHigh = Math.max(o.sandHigh, up); } else o.floor = Math.min(o.floor, up);
              if (!down) { planted[s] = null; return; }
              if (!planted[s]) planted[s] = [v.x, v.z];
              o.steps++; if (sand <= 0.01) o.high = Math.max(o.high, up);
              const slid = Math.hypot(v.x - planted[s][0], v.z - planted[s][1]); if (slid > o.drift) { o.drift = slid; o.who = `the ${i.folk[w].kind} at ${i.folk[w].v.toFixed(1)} m/s${i.folk[w].framed ? '' : ', out of the picture'}`; }
            });
          });
          was = i.folk;
        }
        T.halt();
      }
      return o;
    }, { z });
    const how = `${name}, about the place`;
    ok(`${how}: planted feet stay planted`, r.steps > 300 && r.drift < 0.05 && r.floor > -0.025 && r.high < 0.035, `the ball of the foot moves at most ${(r.drift * 1000).toFixed(0)} mm while it is down (${r.who}), ${(-r.floor * 1000).toFixed(0)} mm below to ${(r.high * 1000).toFixed(0)} mm above the floor`);
    if (r.climbed > 0.05) ok(`${how}: over the dunes and not through them`, r.sandFloor > -0.09 && r.sandHigh < 0.10, `up to ${r.climbed.toFixed(2)} m, shoes at most ${(-r.sandFloor * 100).toFixed(0)} cm into the sand and ${(r.sandHigh * 100).toFixed(0)} cm off it`);
  }
}

// ---------------------------------------------------------------- what scares them
if (doing('fright')) {
  console.log('\n== afraid of it when there is something to be afraid of ==');
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, M = S.monster, o = { far: [0, 0], open: [0, 0], took: 0, wall: [0, 0], near: [0, 0], why: '', why2: '' };
    const eye = (f) => (f.kind === 'kid' ? 1.1 : 1.5), sees = (x, z, f) => T.clear(x, 1.9, z, f.x, f.y + eye(f), f.z);
    const nearest = (x, z) => Math.min(...F.info().folk.map((f) => Math.hypot(f.x - x, f.z - z)));
    // It stands d metres from one of them, in the open or behind something, and
    // no nearer to anybody else. Does anybody mind? Hidden means from all of
    // them, and with half a metre to spare. Such places are rare, so it looks
    // all the way round every one of them, in run after run.
    const spot = (d, hidden, turn) => {
      const all = F.info().folk;
      for (let q = 0; q < 108; q++) {
        const f = all[(q + turn) % 3], a = q * 2.399 + turn, x = f.x + Math.sin(a) * d, z = f.z + Math.cos(a) * d;
        if (nearest(x, z) < d - 0.4 || Math.hypot(x - S.player.pos.x, z - S.player.pos.z) < 5) continue;
        if (E.world.queryAABB({ x: x - 0.9, y: 0.2, z: z - 0.9 }, { x: x + 0.9, y: 2, z: z + 0.9 }, []).length) continue;
        const near = all.filter((g) => Math.hypot(g.x - x, g.z - z) < 17.5);
        if (hidden ? near.every((g) => [-1, -0.5, 0, 0.5, 1].every((w) => !sees(x + w, z, g) && !sees(x, z + w, g))) : [-0.6, 0, 0.6].every((w) => sees(x + w, z, f) && sees(x, z + w, f))) return [x, z];
      }
      return null;
    };
    const test = (d, hidden, into) => {
      for (let n = 0; n < 30 && into[0] < 8; n++) {
        T.fresh((n * 17) % 60 - 30, [-345, 0, -385, -165][hidden ? (n % 2) * 2 : n % 4] - (n % 5) * 9);
        for (let w = 0, at = null; w < 5 && !at; w++) {
          T.wait(40); if (!(at = spot(d, hidden, n + w))) continue;
          T.freeze(); let t = 0, got = false; const y = M.pos.y, was = F.info().folk;
          // Not for long: strolling, they come round the corner in the end.
          for (; t < (d > 9 ? 0.3 : 1.5) && !got; t += T.dt) { M.pos.set(at[0], y, at[1]); T.safe(); got = F.info().folk.some((g) => g.mode === 'startle' || g.mode === 'flee'); }
          // (Out of your sight behind a house, he may be somewhere else already.)
          T.tame(); if (!got && d < 9 && nearest(at[0], at[1]) > 12) continue;
          // (Nor is it plain sight any more if he has walked behind a post meanwhile.)
          if (!got && into === o.open && !F.info().folk.some((g) => Math.hypot(g.x - at[0], g.z - at[1]) < d + 0.6 && sees(at[0], at[1], g))) continue;
          // (And whoever has strolled round the corner meanwhile is not behind a house any more.)
          if (got && into === o.wall && F.info().folk.some((g) => (g.mode === 'startle' || g.mode === 'flee') && sees(at[0], at[1], g))) continue;
          into[0]++; if (!got && into === o.open) o.why2 = `; ${F.info().folk.map((g, k) => `${g.kind} ${g.mode}, ${g.near.toFixed(1)} m off, moved ${Math.hypot(g.x - was[k].x, g.z - was[k].z).toFixed(1)}`).join(', ')}`;
          if (got && into === o.wall) { const g = F.info().folk.find((q) => q.mode === 'startle' || q.mode === 'flee'); o.why = `, the ${g.kind} ${Math.hypot(g.x - at[0], g.z - at[1]).toFixed(1)} m off after ${t.toFixed(2)} s, doing ${g.v.toFixed(1)} m/s`; }
          if (got) { into[1]++; if (into === o.open) o.took = Math.max(o.took, t); }
        }
      }
    };
    test(20, false, o.far); test(13, false, o.open); test(13.5, true, o.wall); test(8, true, o.near);
    return o;
  });
  ok('twenty metres off in plain sight, nobody minds', r.far[0] >= 5 && r.far[1] === 0, `${r.far[1]} of ${r.far[0]} took fright`);
  ok('thirteen metres off in plain sight, they do, and at once', r.open[0] >= 5 && r.open[1] === r.open[0] && r.took < 0.5, `${r.open[1]} of ${r.open[0]}, within ${r.took.toFixed(2)} s${r.why2}`);
  ok('thirteen metres off behind a house, nobody has seen it', r.wall[0] >= 3 && r.wall[1] === 0, `${r.wall[1]} of ${r.wall[0]} took fright${r.why}`);
  ok('eight metres off, behind a house or not, they know', r.near[0] >= 3 && r.near[1] === r.near[0], `${r.near[1]} of ${r.near[0]}`);
}

// --------------------------------------------------------------- never caught
if (doing('chase')) {
  console.log('\n== never caught ==');
  const sum = { n: 0, ran: 0, held: 0, worst: 99, at: '', hit: 0, wet: 0, kid: 0, alone: 0, scared: 0, top: 0, legs: 0 };
  for (const [name, spots] of [['forest', [[0, 0], [20, -40], [-40, -60]]], ['mountain', [[0, -165], [25, -110], [10, -226]]], ['beach', [[0, -640], [30, -600], [-20, -680]]], ['city', [[0, -345], [30, -380], [-25, -420]]]]) {
    const r = await page.evaluate(({ spots }) => {
      const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, M = S.monster, L = E.CONFIG.levels, o = { n: 0, ran: 0, held: 0, worst: 99, at: '', hit: 0, wet: 0, kid: 0, alone: 0, scared: 0, top: 0 };
      for (let r = 0; r < 14; r++) {
        const [x, z] = spots[r % 3]; T.fresh(x + (r * 7) % 13, z); T.wait(40 + (r * 37) % 160); if (!F.info().on) continue;      // no room for them there
        // Every size it has with the speed that goes with it, and the worst one often.
        const lv = r % 2 ? L[L.length - 1] : L[(r / 2) % L.length], i = F.info(), who = i.folk[r % 3], d = r % 5 === 4 ? 11.5 + 1.3 * lv.scale : 17; let a = r * 2.399;
        for (let k = 0; k < 40 && !i.folk.every((f) => Math.hypot(f.x - who.x - Math.sin(a) * d, f.z - who.z - Math.cos(a) * d) > d - 0.1); k++) a += 0.4;
        M.pos.x = who.x + Math.sin(a) * d; M.pos.z = who.z + Math.cos(a) * d; M.scale = lv.scale; T.hunt(lv.speed, lv.scale, r % 4 < 2);
        let ran = false, met = false; const t0 = S.time; o.n++;
        while (S.time - t0 < 10) {
          T.safe(); const j = F.info(), kid = j.folk[2];
          for (const f of j.folk) {
            const gap = Math.hypot(f.x - M.pos.x, f.z - M.pos.z) - T.reach();
            if (gap < o.worst) { o.worst = gap; o.at = `the ${f.kind}, size ${lv.scale} at ${lv.speed} m/s`; }
            if (T.inSomething(f)) o.hit++; if (E.world.waterAt(f.x, f.z) > 0) o.wet++;
            if (f.mode === 'flee') { ran = true; o.top = Math.max(o.top, f.v); }
            // Near enough to feel the ground shake, or in plain sight of one of them?
            else if (!ran && !met) { const d = gap + T.reach(); met = d < 9 || (d < 13 && T.clear(M.pos.x, 1.9, M.pos.z, f.x, f.y + 1.1, f.z)); }
          }
          if (kid.mode === 'flee') { o.scared++; const near = Math.min(...j.folk.slice(0, 2).map((f) => Math.hypot(f.x - kid.x, f.z - kid.z))); o.kid = Math.max(o.kid, near); if (near > 9) o.alone++; }
        }
        // A row of houses can hold it up for all of the ten seconds. Then there is nothing to run from.
        T.tame(); if (ran) o.ran++; else if (!met) o.held++;
      }
      return o;
    }, { spots });
    console.log(`        ${name}: ${r.n} chases, its hands never nearer than ${r.worst.toFixed(1)} m (${r.at})`);
    for (const k of ['n', 'ran', 'held', 'hit', 'wet', 'alone', 'scared']) sum[k] += r[k];
    if (r.worst < sum.worst) { sum.worst = r.worst; sum.at = `${name}, ${r.at}`; } sum.kid = Math.max(sum.kid, r.kid); sum.top = Math.max(sum.top, r.top);
  }
  ok('driven straight at them, its hands never come within a metre of anybody', sum.n >= 40 && sum.worst > 1, `${sum.n} chases of ten seconds, nearest ${sum.worst.toFixed(2)} m: ${sum.at}`);
  ok('they run for it, no faster than people in a cartoon do', sum.ran >= sum.n - sum.held - 2 && sum.held <= 5 && sum.n >= 44 && sum.top < 11.5, `${sum.ran} of ${sum.n} (${sum.held} where walls kept it away from them), up to ${sum.top.toFixed(1)} m/s`);
  ok('and not into anything, nor into the lake', sum.hit === 0 && sum.wet === 0, `${sum.hit} frames in something, ${sum.wet} in the wet`);
  ok('the kid is never left on his own', sum.alone <= sum.scared * 0.03 && sum.kid < 20, `a grown-up within 9 m for ${(100 - (100 * sum.alone) / sum.scared).toFixed(1)}% of the time he is running, never more than ${sum.kid.toFixed(0)} m off`);

  const after = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, M = S.monster, o = { put: 0, bolted: 0, gone: 0, clearIn: 0, puffed: 0, back: 0, waved: 0, tries: 0, seen: 0, hops: 0, near: 0 };
    // Put down right beside one of them, as the game may when it brings it back.
    for (let r = 0; r < 8; r++) {
      T.fresh(r * 11 - 38, [0, -165, -640, -345][r % 4]); T.wait(50 + r * 9);
      const f = F.info().folk[r % 3]; M.pos.x = f.x + 1.4; M.pos.z = f.z + (r % 2 ? 1 : -1); T.hunt(E.CONFIG.levels[r].speed, E.CONFIG.levels[r].scale, true); o.put++;
      let ran = false, away = null, was = F.info().folk; const t0 = S.time;
      while (S.time - t0 < 6) {
        T.safe(); const j = F.info().folk;
        if (j[r % 3].mode === 'flee') ran = true;
        j.forEach((q, k) => { if (Math.hypot(q.x - was[k].x, q.z - was[k].z) > 1 && T.shows(was[k])) o.gone++; });
        const gap = Math.min(...j.map((q) => Math.hypot(q.x - M.pos.x, q.z - M.pos.z))) - T.reach(); if (gap > 1 && away === null) away = S.time - t0; if (gap < 1 && away !== null && S.time - t0 > 3) o.near++;
        was = j;
      }
      if (ran) o.bolted++; o.clearIn = Math.max(o.clearIn, away === null ? 99 : away); T.tame();
    }
    // Then it goes away, and they get their breath back.
    for (let r = 0; r < 4; r++) {
      T.fresh(r * 9 - 14, [0, -165, -640, -345][r]); T.wait(60); const f = F.info().folk[r % 3]; M.pos.x = f.x + 9; M.pos.z = f.z - 9; T.hunt(5, 1.2, true); for (let k = 0; k < 60; k++) T.safe(); T.tame();
      const who = F.info().folk.map((q) => q.mode === 'flee' || q.mode === 'startle'), t0 = S.time, puff = [0, 0, 0], calm = [0, 0, 0], waves = F.info().folk.map((q) => q.waves), waved = [0, 0, 0], seen = [0, 0, 0], off = [0, 0, 0]; let was = F.info().folk;
      while (S.time - t0 < 45) { T.calm(); T.step(); F.info().folk.forEach((q, k) => { if (q.mode === 'puff') puff[k] = 1; if (q.mode === 'calm' && !calm[k]) calm[k] = S.time - t0; if (was[k].mode === 'flee' && q.mode === 'calm' && !q.framed) off[k] = 1; if (q.framed && q.mode === 'calm') seen[k] += T.dt; if (q.waves > waves[k]) waved[k] = 1; if (q.waves < waves[k]) waves[k] = 0; }); was = F.info().folk; }
      who.forEach((ran, k) => { if (!ran) return; o.tries++; if (!off[k] || puff[k]) o.seen++; o.puffed += puff[k]; o.back += calm[k] > 0 && calm[k] < 12 ? 1 : 0; o.waved += waved[k] || seen[k] < 14 ? 1 : 0; });
    }
    return o;
  });
  ok('put down right beside them, it finds they can run; nobody vanishes', after.bolted === after.put && after.gone === 0 && after.clearIn < 4 && after.near === 0, `${after.bolted} of ${after.put} bolted, all out of reach within ${after.clearIn.toFixed(1)} s, ${after.gone} vanished`);
  // Somebody out of the picture is spared the puffing, and a tall one has more out of it.
  ok('once it has gone they stop, puff, and are themselves again', after.tries >= 6 && after.seen >= 3 && after.puffed >= after.seen * (TALL ? 0.5 : 0.7) && after.back === after.tries && after.waved >= after.tries * 0.8, `of ${after.tries}: ${after.puffed} puffed of the ${after.seen} who stopped in the picture, ${after.back} calm within 12 s, ${after.waved} waving again within 45, if they were in the picture`);
}

// ----------------------------------------------------------- out of your way
if (doing('aside')) {
  console.log('\n== out of your way ==');
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, P = S.player, F = E.friends, T = window.__T, o = { hand: [0, 99, 0], car: [0, 99, 0], balked: 0, brushed: 0 };
    for (const [what, speed, from] of [['hand', 7.2, 9], ['car', 13, 24]]) for (let r = 0; r < (what === 'hand' ? 60 : 24); r++) {
      T.fresh((r * 9) % 190 - 50, [0, -345, -165, what === 'hand' ? -640 : -345][r % 4] - (r * 2) % 40); T.wait(45 + (r * 6) % 90);
      const k = r % 3, f = F.info().folk[k], a = r * 1.7, x0 = f.x + Math.sin(a) * from, z0 = f.z + Math.cos(a) * from;
      if (!T.clear(x0, 0.6, z0, f.x, 0.6, f.z) || F.info().folk.some((g) => Math.hypot(g.x - x0, g.z - z0) < 5)) continue;
      P.pos.x = x0; P.pos.z = z0; o[what][0]++; let aside = false, quick = false, balked = 0, brushed = 0;
      // Straight at him, and on, the way somebody does who is not looking.
      const t = F.info().folk[k], dx = t.x - x0, dz = t.z - z0, d = Math.hypot(dx, dz), vx = (dx / d) * speed, vz = (dz / d) * speed;
      for (let q = 0; q < (from / speed + 0.4) / T.dt; q++) {
        P.vel.x = vx; P.vel.z = vz; T.calm(); T.safe(); P.pos.x = x0 + vx * (q + 1) * T.dt; P.pos.z = z0 + vz * (q + 1) * T.dt;
        for (const g of F.info().folk) { const n = Math.hypot(g.x - P.pos.x, g.z - P.pos.z); if (n < o[what][1]) { o[what][1] = n; o[what][3] = `the ${g.kind}, ${g.mode}, try ${r}, ${(q * T.dt).toFixed(1)} s in`; } if (g.mode === 'aside') aside = true; if (n < 0.6) brushed = 1; }
        // Off one way, and then stopped dead to go the other?
        const h = F.info().folk[k]; if (h.mode === 'aside') { if (h.v > 2.5) quick = true; else if (h.v < 1 && quick) { balked = 1; quick = false; } }
      }
      if (aside) o[what][2]++;
      if (what === 'hand') { o.balked += balked; o.brushed += brushed; }
    }
    return o;
  });
  ok('they hop aside for the hand', r.hand[0] >= 25 && r.hand[2] >= r.hand[0] * 0.9 && r.brushed <= 1, `${r.hand[0]} tries, brushed past ${r.brushed} times, nearest ${r.hand[1].toFixed(2)} m (${r.hand[3]}), ${r.hand[2]} times somebody hopped`);
  ok('and know which way, and keep to it', r.balked <= r.hand[0] * 0.2, `${r.balked} of ${r.hand[0]} set off one way and thought better of it`);
  ok('and in good time for something at thirteen metres a second', r.car[0] >= 8 && r.car[1] > 1.35, `${r.car[0]} tries, nearest ${r.car[1].toFixed(2)} m from the middle of it (${r.car[3]}), ${r.car[2]} times somebody hopped`);
}

// ------------------------------------------------------------- and the ground
if (doing('ground')) {
  console.log('\n== what lies about, and what comes down ==');
  const care = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, H = E.hazards, C = E.CONFIG.hazards;
    const o = { laid: 0, trod: '', rocks: 0, close: 99, at: 0, small: true }, was = S.hazards.enabled, every = C.rocks.every;
    S.hazards.enabled = new Set(['thorns', 'mud', 'quicksand', 'vents']);
    for (let n = 0; n < 10; n++) {
      T.fresh((n * 13) % 60 - 30, [0, -165, -640, -345][n % 4] - n); o.laid += H.debug().spots.length;
      for (let k = 0; k < 500; k++) { if (n % 2) T.onward(); T.calm(); T.step(); for (const f of F.info().folk) for (const s of H.debug().spots) if (Math.hypot(f.x - s.x, f.z - s.z) < s.r) o.trod = `${f.kind} in ${s.kind} while ${f.mode}`; }
      T.halt();
    }
    // And where a run begins with the lake at your feet, so that there is hardly
    // room behind you to put anybody: nobody starts in the brambles.
    o.began = 0; for (let n = 0; n < 160; n++) { T.fresh((n * 13) % 60 - 30, -254 + (n % 3) * 4); T.calm(); T.step(); for (const f of F.info().folk) for (const s of H.debug().spots) if (Math.hypot(f.x - s.x, f.z - s.z) < s.r) o.began++; }
    // Running on for a long way, the ground ahead is laid while they walk on it.
    for (let n = 0; n < 8; n++) { T.fresh(n * 29 - 100, [-640, -345, 0, -640][n % 4]); for (let k = 0; k < 500; k++) { T.onward(); T.calm(); T.step(); for (const f of F.info().folk) for (const s of H.debug().spots) if (Math.hypot(f.x - s.x, f.z - s.z) < s.r) o.trod = `${f.kind} in ${s.kind} while ${f.mode}, ${T.away(f).toFixed(0)} m off`; } T.halt(); }
    // Rocks, ten times as often as they really come, on somebody who stands right
    // beside them for as long as they are there.
    S.hazards.enabled = new Set(['rocks']); C.rocks.every = [0.2, 0.3];
    for (let n = 0; n < 6; n++) {
      T.fresh(n * 11 - 26, -165 - n * 3); T.wait(30);
      for (let k = 0; k < 500; k++) {
        const f = F.info().folk[n % 3]; S.player.pos.x += Math.max(-0.2, Math.min(0.2, f.x + 1.2 - S.player.pos.x)); S.player.pos.z += Math.max(-0.2, Math.min(0.2, f.z + 4 - S.player.pos.z));
        T.calm(); T.step(); const d = H.debug().rocks; o.rocks = Math.max(o.rocks, d.length);
        for (const g of F.info().folk) for (const q of d) o.close = Math.min(o.close, Math.hypot(g.x - q.x, g.z - q.z));
      }
    }
    S.hazards.enabled = was; C.rocks.every = every;
    // What the rocks and the cars ask before they come down or drive on.
    T.fresh(0, 0); T.wait(60); const f = F.info().folk[1]; o.small = F.near(f.x + 0.5, f.z, 0.8) && !F.near(f.x + 60, f.z + 60, 0.8);
    return o;
  });
  ok('they walk round the brambles, the mud, the quicksand and the steam', care.laid > 10 && !care.trod && !care.began, `${care.laid} patches about, ${care.trod || 'none trodden in'}, ${care.began} starts in one`);
  ok('no rock ever comes down near them', care.rocks > 0 && care.close > 1.9, `closest ${care.close.toFixed(1)} m, up to ${care.rocks} rocks at once`);
  ok('friends.near() knows where they are', care.small);
}

// ---------------------------------------------------------------- put away
if (doing('away')) {
  console.log('\n== put away at once, and back again ==');
  const away = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, o = {};
    const gone = () => !F.group.visible && !F.info().on;
    // Over the lip of the falls and into the cutscene. The step is a short one,
    // and it only counts if they were still about in the frame before it.
    T.fresh(0, 0); T.wait(40); const lip = -(E.world.lakeZ0 + E.world.lakeHalfZ);
    S.player.pos.set(0, 0, lip); S.player.vel.set(0, 0, 0); T.calm();
    while (E.world.waterAt(0, S.player.pos.z) > 0) S.player.pos.z -= 0.05;
    S.player.pos.z += 0.25; T.key('KeyW', true);
    for (let k = 0; k < 400 && S.phase === 'playing'; k++) { o.about = F.info().on; o.over = F.info().folk.filter((f) => f.z < S.player.pos.z - 3).length; T.calm(); T.step(1 / 120); }
    o.fell = S.phase; o.fall = gone(); let still = true;
    for (let k = 0; k < 60 && S.phase === 'falling'; k++) { T.step(); still = still && gone(); }
    o.stays = still; T.halt();
    // Caught in the middle of everything.
    T.fresh(7, 0); T.wait(60); o.up = F.info().on; E.bus.emit('caught'); T.step();
    o.dead = gone() && S.phase === 'dead' && E.engine.isDeathCamera(); for (let k = 0; k < 120; k++) T.step(); o.deadStays = gone();
    // And a new run starts afresh: nobody about, and when they come nobody still scared.
    o.fresh = 0; o.alone = 0;
    for (let r = 0; r < 8; r++) {
      T.fresh(r * 7 - 20, [0, -165, -640, -345][r % 4]); T.wait(20); const f = F.info().folk[0]; S.monster.pos.x = f.x + 6; S.monster.pos.z = f.z; T.hunt(6, 1.5, false); for (let k = 0; k < 25; k++) T.safe(); T.tame();
      T.fresh(r * 7 - 16, [0, -165, -640, -345][r % 4], true); let close = 99; for (let k = 0; k < 60; k++) { T.calm(); T.step(); if (F.info().on) for (const q of F.info().folk) close = Math.min(close, T.away(q)); }
      if (close > 50) o.alone++; F.call(true); T.wait(1); if (F.info().on && F.info().folk.every((q) => q.mode === 'calm')) o.fresh++;
    }
    return o;
  });
  ok('nobody stands on the far side before you have been over the falls', away.over === 0, `${away.over} of them`);
  ok('gone when the fall begins, and for all of it', away.about && away.fell === 'falling' && away.fall && away.stays, JSON.stringify({ aboutJustBefore: away.about, phase: away.fell, gone: away.fall, stays: away.stays }));
  ok('gone in the same frame as the death camera, and for all of it', away.up && away.dead && away.deadStays);
  ok('a new run starts with nobody near, and when they come nobody is still afraid', away.fresh === 8 && away.alone === 8, `${away.alone} and ${away.fresh} of 8`);
}

// ------------------------------------------------------------ no part in play
if (doing('cloth')) {
  console.log('\n== nothing comes through their clothes ==');
  // Every point of skin, shirt or trouser that lay under something when they were
  // dressed is followed through everything the rig can do, and asked whether it is
  // still under it. Done on the processor, on the body a phone draws.
  const r = await page.evaluate(() => {
    const E = window.__EMEEM__, P = E.friends.people, T = E.ctx.THREE, out = {};
    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), p = new T.Vector3(), q = new T.Vector3(), n = new T.Vector3(), tri = new T.Triangle(), bary = new T.Vector3();
    const POSES = { stand: {}, walk: { v: 1.3 }, stride: { v: 1.9 }, wave: { wave: 1, look: 1 }, 'wave both': { wave: 1, both: 1, joy: 1, look: 1 }, point: { point: 1, look: 1 }, chat: { chat: 1, look: 1 }, flee: { v: 6, jog: 1, fright: 1, look: 1 }, startled: { fright: 1, look: 1 }, 'out of breath': { puff: 1 }, 'hands on hips': { hips: 1, look: 1 }, balance: { balance: 1, v: 0.6 }, skip: { skip: 1, v: 2 }, aside: { v: 2.6, jog: 1 } };
    const UNDER = { neck: 'shirt collar jacket jumper polo lapel0 lapel1 lapelback', handL: 'jacket jumper', handR: 'jacket jumper', calfL: 'trousers', calfR: 'trousers', trousers: 'jacket jumper', shirt: 'jacket' };
    for (const kind in P) {
      const f = P[kind], g = f.mesh.geometry, at = (k) => g.attributes[k], names = f.parts, part = (i) => names[Math.round(at('aAux').getW(i) * 255)], count = at('position').count, dr = f.near, idx = g.index.array;
      const used = new Set(), tris = {}, pos = new Float32Array(count * 3);
      for (let t = dr.start; t < dr.start + dr.count; t += 3) { const w = part(idx[t]); (tris[w] = tris[w] || []).push([idx[t], idx[t + 1], idx[t + 2]]); used.add(idx[t]); used.add(idx[t + 1]); used.add(idx[t + 2]); }
      const get = (v, i) => v.fromArray(pos, i * 3);
      const signed = (i, [x, y, z]) => { get(p, i); tri.set(get(a, x), get(b, y), get(c, z)); tri.closestPointToPoint(p, q); tri.getNormal(n); return [p.distanceTo(q), n.dot(p.clone().sub(q))]; };
      const inside = ([x, y, z]) => { T.Triangle.getBarycoord(q, a, b, c, bary); return Math.min(bary.x, bary.y, bary.z) > 0.02; };
      // Out of the piece it lay under; but can anybody see it, standing three metres off on any side, or is there another fold in the way?
      const ray = new T.Ray(), hit = new T.Vector3(), all = Object.values(tris).flat();
      const seen = (i) => { for (let k = 0; k < 12; k++) {
        ray.direction.set(Math.sin(k * 0.5236) * 3, 1.5 - p.y, Math.cos(k * 0.5236) * 3).normalize(); ray.origin.copy(p).addScaledVector(ray.direction, 0.003);
        if (!all.some(([x, y, z]) => x !== i && y !== i && z !== i && ray.intersectTriangle(get(a, x), get(b, y), get(c, z), false, hit))) return true;
      } return false; };
      for (const i of used) get(p, i).fromBufferAttribute(at('position'), i).toArray(pos, i * 3);
      // Who was under what. (Not what lies right at the edge of it: a wrist comes out of a cuff.)
      const edge = {}, follow = [];
      for (const o in tris) { const c2 = new Map(); for (const t of tris[o]) for (const [x, y] of [[0, 1], [1, 2], [2, 0]]) { const key = [t[x], t[y]].map((i) => [0, 1, 2].map((k) => pos[i * 3 + k].toFixed(4)).join()).sort().join('|'); c2.set(key, [(c2.get(key)?.[0] || 0) + 1, t[x], t[y]]); } edge[o] = [...c2.values()].filter((e) => e[0] === 1).flatMap((e) => [e[1], e[2]]); }
      for (const i of used) {
        const over = UNDER[part(i)]; if (!over) continue;
        // A hand hangs close to a coat and is not in it. What is in the sleeve is what turns with the arm.
        if (/^hand/.test(part(i)) && [0, 1, 2, 3].reduce((m, k) => m + (/^(fore|twist)/.test(f.mesh.skeleton.bones[at('skinIndex').getComponent(i, k)].name) ? at('skinWeight').getComponent(i, k) : 0), 0) < 0.1) continue;
        const near = [];
        for (const o of over.split(' ')) for (const t of tris[o] || []) { if (Math.hypot(pos[i * 3] - pos[t[0] * 3], pos[i * 3 + 1] - pos[t[0] * 3 + 1], pos[i * 3 + 2] - pos[t[0] * 3 + 2]) > 0.14) continue; near.push([signed(i, t), t]); }
        near.sort((x, y) => x[0][0] - y[0][0]);
        if (over.split(' ').some((o) => (edge[o] || []).some((e) => Math.hypot(pos[i * 3] - pos[e * 3], pos[i * 3 + 1] - pos[e * 3 + 1], pos[i * 3 + 2] - pos[e * 3 + 2]) < 0.02))) continue;
        if (!near.length || near[0][0][0] > 0.05) continue;
        const d = signed(i, near[0][1]); if (d[1] >= 0 || !inside(near[0][1])) continue;
        // Only the cloth it lay under: a sleeve that swings past in front of a shirt is not over it.
        follow.push([i, near.slice(0, 16).map((x) => x[1])]);
      }
      const res = out[kind] = { follow: follow.length, worst: 0, pose: '', most: 0, where: '' };
      for (const [name, m] of Object.entries(POSES)) for (const turn of [0, 7, 13, 19]) {
        f.place(0, 0, 0); Object.assign(f.m, { lookX: 2, lookY: 1, lookZ: name === 'flee' ? -6 : 6, pointX: 5, pointZ: 6 }, m);
        for (let k = 0; k < 50 + turn; k++) { f.m.z += f.m.v / 30; f.update(1 / 30); }
        f.mesh.updateMatrixWorld(true); f.mesh.skeleton.update();
        for (const i of used) f.mesh.applyBoneTransform(i, get(p, i).fromBufferAttribute(at('position'), i)).toArray(pos, i * 3);
        let bad = 0, deep = 0, w = '';
        for (const [i, near] of follow) {
          let best = 9, d = null, t0 = null; for (const t of near) { const s = signed(i, t); if (s[0] < best) { best = s[0]; d = s; t0 = t; } }
          signed(i, t0); if (d[1] > 0.004 && inside(t0) && seen(i)) { bad++; if (d[1] > deep) { deep = d[1]; w = part(i) + ', at ' + q.fromBufferAttribute(at('position'), i).toArray().map((x) => x.toFixed(2)) + ' when standing'; } }
        }
        if (deep > res.worst) { res.worst = deep; res.pose = name; res.where = w; }
        if (bad / follow.length > res.most) { res.most = bad / follow.length; res.mostPose = name; }
      }
    }
    return out;
  });
  for (const [kind, x] of Object.entries(r)) ok(`${kind}: what is underneath stays underneath`, x.most < 0.03 && x.worst < 0.02, `${x.follow} points followed through 56 poses; at worst ${(x.most * 100).toFixed(1)}% of them show (${x.mostPose}), the furthest by ${(x.worst * 1000).toFixed(0)} mm (${x.pose}, ${x.where})`);
}

// ------------------------------------------------- what gave them away before
if (doing('looks')) {
  console.log('\n== people, and not dolls ==');
  // Nobody can test that a face looks real. But each of these once did not, and every one of them can be measured.
  const made = JSON.parse(readFileSync(new globalThis.URL('../src/entities/people.json', import.meta.url))), shapes = Object.fromEntries(Object.entries(made).filter(([, m]) => m.shapes).map(([k, m]) => [k, m.shapes]));
  const r = await page.evaluate(async ({ shapes, parting }) => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, P = F.people, V = E.ctx.THREE.Vector3, a = new V(), o = { bytes: 0, phone: 0, missing: '', rim: 0, straight: 0, who: {} };
    // The sheets, and what they weigh. Of the strips hair is made of: nothing in the outermost pixels, where the next strip on the sheet
    // would show as a line beside it; and no hair that keeps to the edge all the way down, which is an outline round every lock.
    for (const kind in P) {
      for (const f of ['.bin', '.colour.small.webp', '.slope.small.webp', '.colour.webp', '.slope.webp', '.fine.bin']) {
        const q = await fetch(`assets/people/${kind}${f}`), b = q.ok ? await q.blob() : null; if (!b || /html/.test(b.type)) { o.missing += ` ${kind}${f}`; continue; }
        o.bytes += b.size; if (/^\.bin|small/.test(f)) o.phone += b.size;
        if (f !== '.colour.webp') continue;
        const im = await createImageBitmap(b, { premultiplyAlpha: 'none' }), c = new OffscreenCanvas(180, 1016), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, -1864, -4); const d = g.getImageData(0, 0, 180, 1016).data, at = (x, y) => d[(y * 180 + x) * 4 + 3];
        for (let lane = 0; lane < 4; lane++) for (const side of [0, 1]) {
          const x = (k) => lane * 45 + (side ? 44 - k : k), first = new Array(15).fill(0); let rim = 0;
          for (let y = 0; y < 1016; y++) { rim += at(x(0), y) + at(x(1), y); let k = 0; while (k < 14 && at(x(k), y) <= 128) k++; first[k]++; }
          o.rim = Math.max(o.rim, rim / 2032); o.straight = Math.max(o.straight, Math.max(...first.slice(0, 14)) / 1016);
        }
      }
    }
    for (const kind in P) {
      const f = P[kind], m = f.mesh, g = m.geometry, idx = g.index.array, at = (i) => f.parts[Math.round(g.attributes.aAux.getW(i) * 255)], w = o.who[kind] = { wave: 0, away: 0, fright: 0, teeth: 0, level: [] }, u = m.material.userData.face;
      const go = (pose, n, each) => { f.place(0, 0, 0); Object.assign(f.m, { lookX: 1, lookY: 1.4, lookZ: 6 }, pose); for (let k = 0; k < n; k++) { f.update(1 / 30); if (each) each(k); } };
      // How wide the mouth goes: waving at somebody is a smile, and from across the road a smile with the mouth shut.
      f.far = false; f.tall = 400; go({ wave: 1, look: 1 }, 240, () => { w.wave = Math.max(w.wave, u.y); });
      f.far = true; f.tall = 100; go({ wave: 1, look: 1 }, 240, () => { w.away = Math.max(w.away, u.y); });
      go({ fright: 1, look: 1 }, 120, () => { w.fright = Math.max(w.fright, u.y); });
      // From further off the top teeth are one plain band of six pieces. Thinned out like the rest of him they were two fangs.
      const mid = { ...g.drawRange }; w.level.push(mid.count / 3); for (let t = mid.start; t < mid.start + mid.count; t += 3) if (at(idx[t]) === 'teethupper') w.teeth++;
      // Out of breath: hands ON the knees. How far is the nearest bit of trouser from the nearest bit of each hand?
      f.far = false; f.tall = 150; go({ puff: 1 }, 90); m.updateMatrixWorld(true); m.skeleton.update(); const own = { ...g.drawRange }, X = { handL: [], handR: [], trousers: [] }, done = new Set(); w.level.unshift(own.count / 3);
      for (let t = own.start; t < own.start + own.count; t++) { const i = idx[t], n = at(i); if (!X[n] || done.has(i)) continue; done.add(i); m.applyBoneTransform(i, a.fromBufferAttribute(g.attributes.position, i)); X[n].push(a.toArray()); }
      w.knee = ['handL', 'handR'].map((h) => Math.min(...X[h].map((p) => Math.min(...X.trousers.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))))));
      // With his eyes shut nobody's pupils look out through the lids. Straight on, is there skin in front of every bit of the iris?
      // (Of the body you can be near to. Further off an eye is two pixels wide and does not shut at all.)
      // And hair lies nearly flat beside a parting: how high does it stand there, as a rule, over the skin below it?
      w.peep = 0; w.iris = 0; w.parting = 0; const P0 = g.attributes.position, P2 = g.attributes.aFace2, size = shapes[kind][2], shut = (i) => [P0.getX(i) + P2.getX(i) * size, P0.getY(i) + P2.getY(i) * size, P0.getZ(i) + P2.getZ(i) * size], open = (i) => [P0.getX(i), P0.getY(i), P0.getZ(i)];
      const over = (q, tris, u, v, up) => { let top = -9; for (const [a, b, c] of tris) { const d = (b[v] - c[v]) * (a[u] - c[u]) + (c[u] - b[u]) * (a[v] - c[v]); if (Math.abs(d) < 1e-12) continue; const s = ((b[v] - c[v]) * (q[u] - c[u]) + (c[u] - b[u]) * (q[v] - c[v])) / d, t = ((c[v] - a[v]) * (q[u] - c[u]) + (a[u] - c[u]) * (q[v] - c[v])) / d; if (s < 0 || t < 0 || s + t > 1) continue; top = Math.max(top, s * a[up] + t * b[up] + (1 - s - t) * c[up]); } return top; };
      {
        const range = own, skin = [], eyes = { eyeL: new Set(), eyeR: new Set() }, hair = new Set(); for (let t = range.start; t < range.start + range.count; t += 3) { const k = at(idx[t]); if (k === 'head') skin.push([idx[t], idx[t + 1], idx[t + 2]]); else if (eyes[k]) for (let j = 0; j < 3; j++) eyes[k].add(idx[t + j]); else if (k === 'hair') for (let j = 0; j < 3; j++) hair.add(idx[t + j]); }
        const lids = skin.map((t) => t.map(shut)); let brow = 0;
        for (const k in eyes) { const e = [...eyes[k]].map((i) => ({ i, p: open(i) })); let x = 0, y = 0, far = -9; for (const { p } of e) { x += p[0] / e.length; y += p[1] / e.length; far = Math.max(far, p[2]); } brow = y; for (const { i, p } of e) if (Math.hypot(p[0] - x, p[1] - y) < 0.0070 && p[2] > far - 0.004) { const out = shut(i)[2] - over(shut(i), lids, 0, 1, 2); w.iris++; if (out > 0) { w.peep++; w.by = Math.max(w.by || 0, out); } } }
        if (kind === 'redhead') { const top = skin.map((t) => t.map(open)), crown = Math.max(...top.flat().map((p) => p[1])), high = []; for (const i of hair) { const p = open(i); if (Math.abs(p[0] - parting) > 0.012 || p[1] < brow + 0.07) continue; const h = over(p, top, 0, 2, 1); if (h > crown - 0.012) high.push(p[1] - h); } high.sort((a, b) => a - b); w.parting = high[high.length >> 1] || 0; }
      }
      // And at rest his toes are not in line, like a tin soldier's.
      go({}, 60); w.toes = Math.abs(f.foot[0].z - f.foot[1].z); w.out = Math.min(f.foot[0].h, -f.foot[1].h) > 0 || Math.min(-f.foot[0].h, f.foot[1].h) > 0;
    }
    // The dark patch under each shoe is under each shoe, and on the ground.
    T.fresh(4, 0); T.wait(30); const q = S.player.pos; F.put({ grownup: { x: q.x - 1, z: q.z - 4, stay: 9 }, redhead: { x: q.x, z: q.z - 4, stay: 9 }, kid: { x: q.x + 1, z: q.z - 4, stay: 9 } }); T.wait(40);
    return o;
  }, { shapes, parting: made.redhead.parting });
  const all = Object.values(r.who), list = (f) => Object.entries(r.who).map(([k, w]) => `${k} ${f(w)}`).join(', ');
  ok('under three and a half megabytes for the three of them, and little over one on a phone', !r.missing && r.bytes < 3.5e6 && r.phone < 1.1e6, `${r.bytes} bytes, ${r.phone} of them on a phone${r.missing ? ', missing' + r.missing : ''}`);
  ok('no outline round their hair', r.rim < 1 && r.straight < 0.36, `${r.rim.toFixed(1)} of 255 in the outermost pixels of a strip, and at most ${(r.straight * 100).toFixed(0)}% of its length ends at the same one`);
  ok('they wave with a smile, not with a scream', all.every((w) => w.wave < 0.13 && w.away < 0.04 && w.fright < 0.62 && w.fright > 0.3), `mouth open by ${list((w) => `${w.wave.toFixed(2)} (from across the road ${w.away.toFixed(2)}, frightened ${w.fright.toFixed(2)})`)}`);
  ok('from further off they have teeth and not fangs', all.every((w) => w.teeth === 6), list((w) => `${w.teeth} pieces`));
  ok('as many triangles as a phone can have, and no more', all.every((w) => w.level[0] <= 6050 && w.level[1] <= 2800), list((w) => w.level.join(' and ')));
  ok('out of breath, they have their hands on their knees and not over them', all.every((w) => w.knee.every((d) => d < 0.03)), list((w) => w.knee.map((d) => `${(d * 1000).toFixed(0)} mm`).join(' and ')));
  ok('shut eyes are shut', all.every((w) => w.iris > 8 && !w.peep), list((w) => `${w.peep} of ${w.iris} points of the iris come through the lids${w.peep ? `, by ${(w.by * 1000).toFixed(1)} mm` : ''}`));
  ok('her hair leaves the parting flat, and nobody sees through her head along it', r.who.redhead.parting > 0 && r.who.redhead.parting < 0.015, `${(r.who.redhead.parting * 1000).toFixed(0)} mm high within a finger's breadth of it`);
  ok('nobody stands to attention', all.every((w) => w.toes > 0.01 && w.out), list((w) => `one foot ${(w.toes * 100).toFixed(1)} cm ahead`));
}

if (doing('part')) {
  console.log('\n== no part in the game ==');
  const part = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, o = { frames: 0, changed: 0, solid: 0 };
    const shot = () => JSON.stringify([S.score, S.phase, S.time, S.player.pos, S.player.vel, S.player.yaw, S.monster.pos, S.monster.vel, S.monster.yaw, S.stats, S.camera.shake, S.input]);
    for (let n = 0; n < 4; n++) {
      T.fresh(n * 8 - 12, [0, -165, -640, -345][n]); T.wait(30);
      if (n % 2) { const f = F.info().folk[0]; S.monster.pos.x = f.x + 9; S.monster.pos.z = f.z; T.hunt(6, 1.3, false); }
      for (let k = 0; k < 120; k++) {
        if (n % 2) T.safe(); else { T.calm(); T.step(); }
        // Their own update, alone, between two looks at everything that counts.
        const a = shot(); F.update(1 / 240, E.ctx); if (a !== shot()) o.changed++; o.frames++;
        for (const q of F.info().folk) if (E.world.queryAABB({ x: q.x - 0.1, y: 0.1, z: q.z - 0.1 }, { x: q.x + 0.1, y: 1.5, z: q.z + 0.1 }, []).length) o.solid++;
      }
      T.tame();
    }
    return o;
  });
  ok('the score, the player and the Protector are exactly as they were', part.frames > 300 && !part.changed, `${part.frames} frames compared`);
  ok('and there is nothing solid about them', part.solid === 0);
}

// ------------------------------------------------------------ played for real
if (doing('play')) {
  console.log('\n== played for real ==');
  await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T;
    /** Looks at every frame for the one thing that must never happen: somebody
     *  turning up, or going, or being somewhere else, where it shows. */
    window.__watch = () => {
      const o = { n: 0, on: 0, pops: [], odd: 0, wet: 0, was: null, showed: null, waves: 0 };
      o.look = (dt, tag) => {
        const i = F.info().folk, show = i.map((f) => f.drawn && T.shows(f)); o.n++;
        i.forEach((f, k) => {
          if (!Number.isFinite(f.x + f.y + f.z + f.h + f.v)) o.odd++;
          if (f.drawn && E.world.waterAt(f.x, f.z) > 0) o.wet++;
          if (!o.was) return;
          const w = o.was[k], far = Math.hypot(f.x - w.x, f.z - w.z); o.waves += f.waves > w.waves ? 1 : 0;
          if ((far > 1 + 12 * dt || w.drawn !== f.drawn) && (o.showed[k] || show[k])) o.pops.push(`${tag}: the ${f.kind} ${o.showed[k] ? 'left' : 'came'}, ${f.mode}`);
        });
        if (i.some((f) => f.drawn && T.away(f) < 30 && T.seen(f.x, f.y + 1.2, f.z))) o.on++;
        o.was = i; o.showed = show;
      };
      return o;
    };
    /** Two thirds of a real minute has every kind of frame in it: see `hitches`. */
    let seed = 7; window.__rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    window.__hitch = () => { const r = window.__rnd(); return r < 0.02 ? 2 : r < 0.25 ? 1 / 144 : r < 0.55 ? 1 / 60 : r < 0.9 ? 1 / 30 : 0.08; };
  });
  const sum = { n: 0, on: 0, pops: [], odd: 0, frights: 0, waves: 0, gap: 99 };
  for (const [n, [name, z]] of PLACES.entries()) {
    const r = await page.evaluate(({ n, name, z }) => {
      // The Protector itself, after you, with everything it does; and a phone that
      // stutters. Early in a run and late in one, and a sky of each kind.
      const E = window.__EMEEM__, S = E.state, M = S.monster, F = E.friends, T = window.__T, o = { frights: 0, gap: 99 }, W = window.__watch(), sky = S.env.weather;
      for (const lv of [0, 5]) {
        T.tame(); S.env.weather = ['clear', 'snow', 'rain', 'fog'][(n + lv) % 4]; S.threat.start = lv; S.spawn.x = lv * 6 - 12; S.spawn.z = z + 10; E.startRun(); S.spawn.x = S.spawn.z = 0; S.threat.start = 0; T.halt(); W.was = null;
        const t0 = S.time; let scared = false, beat = -1;
        while (S.time - t0 < 24) {
          if (Math.floor(S.time / 6) % 2) T.onward(); else T.halt();
          // (They come and go by themselves; only more often than they would.)
          if (!F.info().on && Math.floor(S.time / 4) !== beat) { beat = Math.floor(S.time / 4); F.call(); }
          const dt = window.__hitch(); T.safe(dt); W.look(Math.min(dt, 0.05), `${name}, ${S.env.weather}`);
          const now = W.was.some((f) => f.mode === 'flee'); if (now && !scared) o.frights++; scared = now;
          for (const f of W.was) if (f.drawn) o.gap = Math.min(o.gap, Math.hypot(f.x - M.pos.x, f.z - M.pos.z) - T.reach());
        }
      }
      T.halt(); S.env.weather = sky; return { ...o, n: W.n, on: W.on, pops: W.pops, odd: W.odd, waves: W.waves };
    }, { n, name, z });
    for (const k of ['n', 'on', 'odd', 'frights', 'waves']) sum[k] += r[k]; sum.pops.push(...r.pops); sum.gap = Math.min(sum.gap, r.gap);
  }
  ok('with the Protector after you, every weather and a phone that stutters, nobody comes or goes in the picture', sum.pops.length === 0 && sum.odd === 0 && sum.n > 3000, `${sum.n} frames, somebody showing in ${((100 * sum.on) / sum.n).toFixed(0)}% of them, ${sum.pops.length} jumps ${sum.pops.slice(0, 3).join('; ')}`);
  ok('they still wave, and still run for it', sum.waves >= 8 && sum.frights >= 2 && sum.gap > 1, `${sum.waves} waves, ${sum.frights} frights, its hands never nearer than ${sum.gap.toFixed(1)} m`);

  const under = await page.evaluate(() => {
    // The world is still being put down a long way off, and now and then a boulder
    // lands on top of one of them. He steps out from under it, as a man would.
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, P = S.player.pos, M = S.monster, o = { tries: 0, most: 0, out: 0 }, q = [];
    for (let r = 0; r < 24 && o.tries < 8; r++) {
      T.fresh(r * 17 - 180, [0, -165, -640][r % 3]); T.wait(10);
      E.world.queryAABB({ x: P.x - 26, y: 0.3, z: P.z - 30 }, { x: P.x + 26, y: 1.4, z: P.z + 8 }, q);
      const c = q.find((b) => { const w = Math.min(b.max.x - b.min.x, b.max.z - b.min.z); return w > 1.6 && w < 4; }); if (!c) continue;
      const x = (c.min.x + c.max.x) / 2 + 0.2, z = (c.min.z + c.max.z) / 2; o.tries++;
      F.put({ grownup: { x, z, stay: 60 } }); M.pos.x = x + 9; M.pos.z = z + 9; T.hunt(5, 1, false); let a = F.info().folk[0], t = 0, off = false;
      // (Somewhere else altogether, once he is out of the picture, is not a jump.)
      for (; t < 6; t += T.dt) { T.safe(); const b = F.info().folk[0], far = Math.hypot(b.x - a.x, b.z - a.z); if (far > 6) { off = true; break; } o.most = Math.max(o.most, far / T.dt); a = b; if (!T.inSomething(a) && t > 1) break; }
      if (off || !T.inSomething(a)) o.out++; T.tame();
    }
    return o;
  });
  ok('under a boulder that has just been put down, one of them steps out of it and does not jump', under.tries >= 5 && under.out === under.tries && under.most < 25, `${under.tries} times, out of it ${under.out}, never faster than ${under.most.toFixed(1)} m/s`);

  const ends = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, o = {};
    const level = (id, end) => {
      E.campaign.start(id); F.call(true); for (let k = 0; k < 150; k++) { T.calm(); T.step(); }
      const W = window.__watch(); W.look(T.dt, id); const up = F.info().on; end();
      for (let k = 0; k < 200; k++) { T.calm(); T.step(); W.look(T.dt, `${id} ${S.phase}`); }
      const r = { phase: S.phase, up, there: F.info().on, pops: W.pops.length }; E.campaign.leave(); return r;
    };
    // Out of time there is no kill to look at, and won there is nothing wrong: the
    // world stands still behind the card, and it still has people in it.
    o.time = level('peaks-6', () => { S.time = 9999; });
    o.won = level('pines-1', () => { for (let k = 0; k < 200 && S.phase === 'playing'; k++) { E.bus.emit('collect', { kind: 'emeem', points: 1 }); T.calm(); T.step(); } });
    // Out on the water there is nobody, and nobody steps off the shore after you.
    T.fresh(0, -232); T.wait(20); const b = E.boats.debug().boats[1], W = window.__watch(); S.player.pos.set(b.x, 0, b.z); let rode = 0;
    for (let k = 0; k < 420 && S.phase === 'playing'; k++) { T.calm(); S.player.hull = 1; T.key('KeyW', k < 80); T.key('KeyS', k > 130 && k < 330); T.step(); if (E.boats.riding()) rode++; W.look(T.dt, 'canoe'); }
    T.halt(); o.boat = { rode, pops: W.pops.length, wet: W.wet, phase: S.phase };
    // The card at the end of a run, and what its button does.
    T.fresh(3, 0); T.wait(40); E.bus.emit('caught'); for (let k = 0; k < 100; k++) T.step(); E.bus.emit('restart'); F.call(true); T.wait(30); o.again = F.info().on && S.phase === 'playing' && S.time > 0.5;
    // (Upright, a phone is held until it is turned, so there is no letting go of it.)
    if (matchMedia('(orientation: portrait)').matches) { o.paused = o.resumed = true; return o; }
    const held = () => JSON.stringify(F.info().folk.map((f) => [f.x, f.z, f.h])); E.pause.pause(); const a = held(); for (let k = 0; k < 60; k++) T.step(0.1); o.paused = S.held && a === held();
    // Let go again. It counts down by the page's clock, which this file's is not:
    // ahead of it or behind it, step until it says so.
    E.pause.resume(); for (let k = 0; k < 60000 && E.pause.held; k++) T.step(0.1); o.resumed = !E.pause.held; T.fresh(0, 0); T.wait(5); o.resumed = o.resumed && S.time > 0.1;
    return o;
  });
  ok('out of time or won, they are still there behind the card', ends.time.phase === 'dead' && ends.won.phase === 'won' && [ends.time, ends.won].every((e) => e.up && e.there && !e.pops), JSON.stringify([ends.time, ends.won]));
  ok('nobody follows a canoe into the lake', ends.boat.rode > 200 && !ends.boat.wet && !ends.boat.pops && ends.boat.phase === 'playing', JSON.stringify(ends.boat));
  ok('they are back with the button on the card, and stand still while the game is held', ends.again && ends.paused && ends.resumed, JSON.stringify({ again: ends.again, paused: ends.paused, resumed: ends.resumed }));

  // Turning the phone in the middle of it. Held upright the game waits, and they
  // with it; turned back, or in a window of another shape, they carry on.
  const turned = [], was = page.viewportSize();
  for (const [width, height] of [...(TALL ? [[430, 700], [330, 700]] : [[1280, 720], [390, 844]]), [was.width, was.height]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
    turned.push(await page.evaluate(() => {
      const T = window.__T, E = window.__EMEEM__, upright = innerWidth < innerHeight, held = E.pause.held, at = () => JSON.stringify(E.friends.info().folk.map((f) => [f.x, f.z]));
      if (held && upright) { const a = at(); for (let k = 0; k < 30; k++) T.step(); return { aspect: E.engine.camera.aspect, ok: a === at() && matchMedia('(pointer: coarse)').matches }; }
      const before = at(); if (held) { E.pause.resume(); for (let k = 0; k < 60000 && E.pause.held; k++) T.step(0.1); }
      const W = window.__watch(), t0 = E.state.time, same = before === at(); for (let k = 0; k < 120; k++) { T.calm(); T.step(); W.look(T.dt, 'turned'); }
      return { aspect: E.engine.camera.aspect, ok: (held || same) && !W.pops.length && !W.odd && E.state.time - t0 > 1, pops: W.pops };
    }));
  }
  ok('turning the phone, or another shape of window, moves nobody', turned.every((t) => t.ok) && new Set(turned.map((t) => t.aspect.toFixed(1))).size > 1, JSON.stringify(turned.map((t) => ({ ...t, aspect: +t.aspect.toFixed(2) }))));
  const held = await page.evaluate(() => {
    const E = window.__EMEEM__, T = window.__T, R = E.engine.renderer.info, out = [];
    // A shape is counted from the first time it is in the picture, and the litter on the ground alone has some dozens: it takes
    // about fifty places to have seen nearly all of them (193 after eighty-four). One left behind every run would be twelve here.
    for (let r = 0; r < 60; r++) { T.fresh(r * 13 - 220, [0, -165, -640, -345][r % 4]); for (let k = 0; k < 8; k++) { T.calm(); T.step(T.dt, k === 7); } if (r >= 47 && r % 4 === 3) out.push([R.memory.geometries, R.memory.textures, R.programs.length]); }
    return out;
  });
  const [first, final] = [held[0], held[held.length - 1]];
  ok('sixty runs on, no more is held than after forty-eight', final[0] <= first[0] + 4 && final[1] <= first[1] + 1 && final[2] <= first[2] + 2, held.map((h) => h.join('/')).join('  ') + ' geometries/textures/programs');
}

// ------------------------------------------------------- the dark under a shoe
if (doing('tread')) {
  console.log('\n== under their shoes ==');
  const tread = await page.evaluate(() => {
    const E = window.__EMEEM__, F = E.friends, T = window.__T;
    // On the ground under every sole that is flat on it, whatever the ground does,
    // and under nobody who is in the air.
    const mesh = F.group.getObjectByName('tread'), at3 = mesh.geometry.attributes.aTread, spot = mesh.geometry.attributes.position, d = { flat: 0, light: 0, up: 0, left: 0, off: 0 };
    for (const [n, z] of [0, -165, -640, -345].entries()) {
      T.fresh(n * 9 - 8, z); T.wait(20);
      for (let k = 0; k < 260; k++) {
        T.calm(); T.step(); const i = F.info().folk; if (k % 4) continue;
        i.forEach((w, q) => w.feet.forEach((t, s) => {
          const c = (q * 2 + s) * 4, dark = at3.getZ(c), h = F.people[w.kind].foot[s].py; if (!w.drawn) { if (dark > 0) d.left++; return; }
          if (h > 0.13) { d.up++; if (dark > 0.02) d.left++; } else if (h < 0.005) { d.flat++; if (dark < 0.5) d.light++; for (let e = 0; e < 4; e++) d.off = Math.max(d.off, Math.abs(spot.getY(c + e) - E.world.sampleGroundY(spot.getX(c + e), spot.getZ(c + e))), Math.hypot(spot.getX(c + e) - t.x, spot.getZ(c + e) - t.z) - 0.36); }
        }));
      }
    }
    T.fresh(0, 0); return d;
  });
  ok('it is dark under a shoe on the ground, and not under one in the air', tread.flat > 300 && tread.up > 5 && !tread.light && !tread.left && tread.off < 0.03, JSON.stringify(tread));
}

// --------------------------------------------------------------------- cost
if (doing('cost')) {
  console.log('\n== what they cost ==');
  const cost = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, g = E.engine.gpu, o = { calls: 0, tris: 0, usual: 0, frames: 0, ms: [], scared: [] };
    const with_ = () => { T.draw(); T.draw(); const a = [g.calls, g.triangles]; F.group.visible = false; T.draw(); const b = [g.calls, g.triangles]; F.group.visible = true; return [a[0] - b[0], a[1] - b[1]]; };
    T.fresh(6, -345); T.wait(20);
    // All three right in front of the lens, as dear as they ever get.
    const P = S.player.pos; F.put({ grownup: { x: P.x - 1.2, z: P.z + 3, stay: 60 }, redhead: { x: P.x, z: P.z + 3, stay: 60 }, kid: { x: P.x + 1.1, z: P.z + 3, stay: 60 } });
    T.calm(); T.step(1 / 60); T.step(1 / 60); [o.calls, o.tris] = with_(); o.said = F.info().folk.reduce((a, f) => a + f.triangles + f.shadow, 0);
    T.fresh(6, -345);
    for (let n = 0; n < 6; n++) { T.wait(80); const [c, t] = with_(); o.calls = Math.max(o.calls, c); o.usual += t / 6; }
    // In batches, because a page is only told the time to a tenth of a millisecond;
    // and not the slow ones, because this machine has other things to do, and all
    // that other work can do to a batch is make it longer.
    const batch = (into, scared) => { for (let b = 0; b < 24; b++) { let ms = 0; for (let k = 0; k < 40; k++) { if (scared) T.safe(1 / 60); else { T.calm(); T.step(1 / 60); } const a = performance.now(); F.update(1 / 60, E.ctx); ms += performance.now() - a; } into.push(ms / 40); } into.sort((a, b) => a - b); };
    // With half a dozen other programs at it even the better quarter is not the
    // walkers' own, so what is too slow is timed again. What really is, stays so.
    // And each once for nothing first: a browser that has only just opened takes twice as long over anything, whoever wrote it.
    for (o.goes = 1; ; o.goes++) {
      o.ms.length = o.scared.length = 0; T.fresh(6, 0); T.wait(30); if (o.goes === 1) batch([], false); batch(o.ms, false);
      const f = F.info().folk[0]; S.monster.pos.x = f.x + 12; S.monster.pos.z = f.z; T.hunt(7, 1.5, true); if (o.goes === 1) batch([], true); batch(o.scared, true); T.tame();
      if (o.goes === 4 || (o.ms[6] < 0.15 && o.scared[6] < 0.15)) break;
    }
    return o;
  });
  ok('at most 7 draw calls for the three, shadows included', cost.calls >= 1 && cost.calls <= 7, `${cost.calls} calls`);
  ok('at most 21,000 triangles at their very dearest, shadows included', cost.tris > 3000 && cost.tris <= 21000 && cost.said <= 21000, `${cost.tris} drawn right in front of the lens, ${Math.round(cost.usual)} as they usually stand`);
  ok('under 0.15 ms of script a frame', cost.ms[6] < 0.15 && cost.scared[6] < 0.15, `${cost.ms[6].toFixed(3)} ms strolling and ${cost.scared[6].toFixed(3)} ms running for it, in the better quarter of 24 batches (in the middle ones ${cost.ms[12].toFixed(3)} and ${cost.scared[12].toFixed(3)}; timed ${cost.goes}x)`);
  const none = await page.evaluate(() => {
    const E = window.__EMEEM__, S = E.state, F = E.friends, T = window.__T, g = E.engine.gpu;
    T.fresh(0, 0); T.wait(5); E.bus.emit('caught'); T.step(1 / 30, true); const a = g.calls; F.group.visible = false; T.draw(); return { a, b: g.calls, on: F.info().on, phase: S.phase };
  });
  ok('and nothing at all when they are not there', !none.on && none.a === none.b, `${none.a} calls against ${none.b}`);
}

ok('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n - ${fails.join('\n - ')}\n` : '\nall passed\n');
process.exit(fails.length ? 1 : 0);
