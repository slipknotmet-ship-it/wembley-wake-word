/**
 * Learn mode played in plain node with the real play.js, monster.js, player.js and world.js.
 * It asks what a card full of text cannot tell: what becomes of somebody who took the wrong
 * one, of somebody who stands there and does not know it, and of somebody he has caught.
 *
 *   node tools/learn-play-node.mjs [--only miss,caught,face,ready,hop] [--n 48] [--seed 1] [--tell]
 */
import './learn-stand.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const N = +arg('--n', 48), ONLY = arg('--only', ''), TELL = process.argv.includes('--tell'), doing = (s) => !ONLY || ONLY.split(',').includes(s);
let dice = +arg('--seed', 1) * 7919 + 13; Math.random = () => { dice = (dice * 48271) % 2147483647; return dice / 2147483647; };
let day = 1.8e12; Date.now = () => day;

const fails = []; let count = 0;
const ok = (label, cond, detail = '') => { count++; console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`); if (!cond) fails.push(label); };

/* -------------------------------------------------------------- the game */
const THREE = await import('three');
const { CONFIG } = await import('../src/core/config.js');
const { state, resetState } = await import('../src/core/state.js');
const { createWorld } = await import('../src/world/world.js');
const { createLearn } = await import('../src/learn/play.js');
const { createMonster } = await import('../src/entities/monster.js');
const { createPlayer } = await import('../src/entities/player.js');
const { stoneOf } = await import('../src/learn/stones.js');
const { STEPS, hintOf } = await import('../src/learn/steps.js');
const nothing = globalThis.nothing;

const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, innerWidth / innerHeight, 0.1, 200); camera.updateProjectionMatrix();
const size = (w, h) => { globalThis.innerWidth = w; globalThis.innerHeight = h; camera.aspect = w / h; camera.updateProjectionMatrix(); };
const heard = {}, bus = { on: (k, f) => (heard[k] ||= []).push(f), emit: (k, e) => (heard[k] || []).forEach((f) => f(e)), off() {} };
const engine = { level: 1, tier: { near: 18 }, camera, sunDir: new THREE.Vector3(-0.56, 0.68, 0.47).normalize(), isDeathCamera: () => false, isCinematic: () => false, setCinematic() {} };
const off = { group: new THREE.Group() };
const ctx = { THREE, CONFIG, state, bus, scene: new THREE.Scene(), camera, renderer: {}, engine, assets: nothing(), audio: nothing(), campaign: { leave() {}, status: 'idle', objectives: [] }, friends: off, pickups: off, falls: { ashore: () => false, used: () => false }, cars: null };
let key = 0;
globalThis.signs = {
  group: new THREE.Group(), all: [], swatch() {}, clear() { this.all.length = 0; }, give(k) { this.sink(k); }, sink(k) { const i = this.all.findIndex((s) => s.key === k); if (i >= 0) this.all.splice(i, 1); }, nudge() {}, shower() {}, update() {}, find: () => null,
  put(text, x, z, wait, from, dress) { const s = { key: ++key, text, x, z, hop: !!from, from: new THREE.Vector3(x, 1, z), half: stoneOf(text, dress).half, yaw: 0 }; this.all.push(s); return s.key; },
};
resetState(); state.player.grabPoint ||= new THREE.Vector3();
ctx.world = createWorld(ctx);
const player = createPlayer(ctx), monster = createMonster(ctx);
const startRun = () => { resetState(); ctx.world.reset(); player.reset(); monster.reset(); state.phase = 'playing'; learn.onRunStart(); };
/** His own step, and which way he meant to go when it was done. */
let heads = 0; const step = monster.fixedUpdate, ordinary = monster.fixedUpdate = (dt, c) => { step(dt, c); heads = state.monster.yaw; };
/** The game as it is without any of this. */
const startEndless = () => { resetState(); ctx.world.reset(); player.reset(); monster.reset(); state.phase = 'playing'; };
const learn = ctx.learn = createLearn(ctx, { uiRoot: null, emeems: { group: new THREE.Group() }, monster, cars: {}, startRun });
bus.on('restart', () => { if (state.mode === 'learn') startRun(); });
const DT = 1 / 30, FIXED = 1 / 120; let acc = 0;
function tick() {
  day += DT * 1000; state.time += DT; state.dt = DT; acc += DT;
  while (acc >= FIXED) { player.fixedUpdate(FIXED, ctx); monster.fixedUpdate(FIXED, ctx); acc -= FIXED; }
  ctx.world.update(DT, ctx); learn.update(DT); learn.late(DT);
}
/** Goes to a place at so many metres a second, or stands. */
function go(x, z, v = 7.2) { const p = state.player.pos, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1, k = v / CONFIG.player.walkSpeed; state.input.x = dx / d * k; state.input.z = -dz / d * k; }
const stand = () => { state.input.x = state.input.z = 0; };
const wait = (s, f = () => false) => { for (let i = 0; i < s * 30; i++) { if (f()) return true; tick(); } return f(); };

await new Promise((r) => setTimeout(r, 20)); await learn.prepare();
const C = learn.core, next = C.nextRound; let one = null;
C.nextRound = () => { const R = next.call(C); R.ids = R.ids.map(() => one.id); R.step = one.i; return R; };
/** One question of one step, in one place, and the stones lie there. */
function ask(kind, i, id, place) {
  one = { kind, i, id }; C.setGrade(STEPS[kind][i].grade); C.data.step[kind] = i; C.data.played = 0; C.data.rounds = 1; C.data.due = {}; stand();
  learn.start(kind, place); wait(20, () => learn.stage === 'play'); wait(0.7); return learn.view.q;
}
const steps = (kinds) => kinds.flatMap((k) => STEPS[k].map((st, i) => ({ kind: k, i, id: st.id, pool: st.pool })));
const view = learn.view, PLACES = ['forest', 'beach', 'city'], few = (l) => (l.length ? l.slice(0, TELL ? 60 : 4).join(' | ') : '');
let r = 7; const rnd = () => { r = (r * 48271) % 2147483647; return r / 2147483647; }, any = (l) => l[Math.floor(rnd() * l.length)];

/* ----------------------------------------------- can all of them be read? */
const _v = new THREE.Vector3(), LOOK = new THREE.Vector3();
/** How much of every stone is behind another, as the camera sees them when it has come to rest. */
function hidden() {
  const p = state.player.pos, c = CONFIG.camera; camera.position.set(p.x, c.height, p.z + c.distance); camera.lookAt(LOOK.set(p.x, 1, p.z - c.lookAhead)); camera.updateMatrixWorld();
  const at = (x, y, z) => { _v.set(x, y, z).project(camera); return [(_v.x + 1) * innerWidth / 2, (1 - _v.y) * innerHeight / 2]; };
  const b = learn.lying.map((o) => { const s = signs.all.find((x) => x.key === o.key), far = Math.hypot(p.x - o.x, p.z + c.distance - o.z), k = 0.70 + 0.30 * Math.max(0, Math.min(1, (far - 7.6) / 7.4)) + 0.14 * Math.max(0, Math.min(1, (far - 15) / 8)), y = s.half[1] * k, [mx, my] = at(o.x, y, o.z), [ex] = at(o.x + s.half[0] * k, y, o.z), [, uy] = at(o.x, y * 2, o.z); return { t: o.text, x: mx, y: my, w: ex - mx, h: my - uy, z: o.z }; });
  return b.map((a) => { let most = 0, by = ''; for (const q of b) if (q !== a && q.z > a.z) { const ox = Math.max(0, Math.min(a.x + a.w, q.x + q.w) - Math.max(a.x - a.w, q.x - q.w)) / (2 * a.w), oy = Math.max(0, Math.min(a.y + a.h, q.y + q.h) - Math.max(a.y - a.h, q.y - q.h)) / (2 * a.h); if (ox * oy > most) { most = ox * oy; by = q.t; } } return { t: a.t, most, by, h: a.h * 2 }; });
}
if (doing('miss')) {
  console.log('\n== after one that was not wanted: all of them come up again, and can they be read? ==');
  for (const [w, h] of [[832, 384], [568, 320]]) for (const place of PLACES) {
    size(w, h); const all = { first: [0, 0, 0], miss: [0, 0, 0] }, tell = []; let n = 0, hops = 0, low = 99;
    for (const list of [steps(['remember']), steps(['numbers', 'words'])]) for (let g = 0; g < N; g++) {
      const st = list[g % list.length], q = ask(st.kind, st.i, any(st.pool), place); if (learn.stage !== 'play') continue;
      const note = (o, when) => { const b = hidden(), m = Math.max(...b.map((x) => x.most)), want = b.filter((x) => learn.fits().includes(x.t)); o[0] += m > 0.25; o[1] += m > 0.5; o[2] += want.length > 0 && Math.min(...want.map((x) => x.most)) > 0.25; if (m > 0.25) tell.push(`${when} ${q.id}: ${b.filter((x) => x.most > 0.25).map((x) => `${x.t} ${Math.round(x.most * 100)}% behind ${x.by}`).join(', ')}`); low = Math.min(low, ...b.map((x) => x.h)); };
      const wrong = learn.lying.filter((o) => !learn.fits().includes(o.text)); if (!wrong.length) continue;
      const first = [0, 0, 0]; note(first, 'first');
      const o = any(wrong), was = q.misses; for (let f = 0; f < 200 && q.misses === was && !q.done; f++) { const l = learn.lying.find((x) => x.text === o.text); if (l) go(l.x, l.z); tick(); }
      if (q.misses === was) { stand(); continue; }
      // One lets go at once, the next runs on for a moment.
      if (g % 2) wait(0.2); stand(); wait(1); hops += signs.all.some((s) => s.hop); wait(1.5); if (learn.stage !== 'play' || view.q !== q) continue;
      n++; first.forEach((v, i) => { all.first[i] += v; }); note(all.miss, 'after a miss');
    }
    const pc = (v) => `${(v / n * 100).toFixed(1)}%`;
    ok(`${w} x ${h}, ${place}: hardly ever is a stone more than a quarter hidden after a miss, and not the one that is wanted`, n > N && all.miss[0] / n <= (w < 800 && place === 'city' ? 0.05 : 0.02) && all.miss[2] / n <= 0.02, `${n} misses: a quarter ${pc(all.miss[0])}, half ${pc(all.miss[1])}, the one that is wanted ${pc(all.miss[2])}; the first time ${pc(all.first[0])}, ${pc(all.first[1])}, ${pc(all.first[2])}; lowest stone ${low.toFixed(0)} px; the sweet out of the hand ${pc(hops)} ${few(tell.filter((x) => !x.startsWith('first')))}`);
  }
}


/* ------------------------------------------------ somebody who stands there */
/** Stands still until he has had him once more, and says after how long. */
function caughtAgain(most = 60) { const n = C.round.caught; let s = 0; stand(); while (C.round.caught === n && s < most * 30) { tick(); s++; } return C.round.caught > n ? s / 30 : 0; }
if (doing('caught')) {
  console.log('\n== who does not know it and stands there gets help, and it is no miss ==');
  size(832, 384); const none = [], miss = [], empty = [], took = []; let n = 0, seen = 99;
  steps(Object.keys(STEPS)).forEach((st, i) => {
    const q = ask(st.kind, st.i, any(st.pool), PLACES[i % 3]), before = q.hint, pictures = q.what === 'mem' || q.what === 'back'; if (learn.stage !== 'play') return; n++;
    for (let k = 1; k <= 3; k++) {
      const s = caughtAgain(); if (!s) { took.push(`${q.id}: not caught for the ${k}. time`); break; }
      if (before || q.hint < 1) none.push(`${q.id} after ${k}`);
      if (q.what === 'tally') { const l = hintOf(q).match(/\d+/g) || []; for (const v of q.look) if (!l.includes(v)) empty.push(`${q.id}: no ${v} in "${hintOf(q)}"`); }
      if (pictures) { let t = 0; while (view.peek > 0 && t < 300) { tick(); t++; } seen = Math.min(seen, t / 30); if (t / 30 < 2.9 + 0.4 * (q.look.length - 3)) empty.push(`${q.id} ${(t / 30).toFixed(1)} s`); }
    }
    if (q.misses || q.got.length) miss.push(`${q.id}: ${q.misses} misses, ${q.got.length} got`);
  });
  ok('he has had you once, and the first help is on the card', n > 50 && !none.length && !took.length, `${n} steps, three times each ${few([...none, ...took])}`);
  ok('and it does not count as a miss, nor is anything taken', !miss.length, few(miss));
  ok('what had to be remembered stands there again, long enough to look', !empty.length, `at least ${seen.toFixed(1)} s ${few(empty)}`);
  const look = [], short = [];
  for (const st of steps(['remember']).filter((x) => x.id !== 'tally')) { const q = ask(st.kind, st.i, st.pool[0], 'beach'), o = learn.lying.find((x) => !learn.fits().includes(x.text)); while (!q.misses && !q.done) { const l = learn.lying.find((x) => x.text === o.text); if (!l) break; go(l.x, l.z); tick(); } stand(); let t = 0; const say = view.say; while (view.peek > 0 && t < 300) { if (!view.say) short.push(q.id); tick(); t++; } if (view.say) short.push(`${q.id} ${view.say}`); look.push(`${q.look.length}: ${(t / 30).toFixed(1)} s`); if (!say || t < 88) short.push(`${q.id} ${say} ${t}`); }
  ok('and after a miss "Look again" stands there as long as the pictures do', !short.length, `${look.join(', ')} ${few(short)}`);
}

/* --------------------------------------------- which way he looks at you */
if (doing('face')) {
  console.log('\n== he sits there with his face to you, and gets up again without a jerk ==');
  size(832, 384); const m = state.monster, p = state.player.pos, FAST = 9 * DT + 0.02, turned = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  const to = (x, z) => turned(Math.atan2(m.pos.x - x, m.pos.z - z) - m.yaw);
  const away = [], jerk = [], spun = [], list = steps(Object.keys(STEPS)); let n = 0, up = 0, most = 0, round = 0;
  for (let g = 0; g < Math.max(45, N); g++) {
    const st = list[(g * 7) % list.length], q = ask(st.kind, st.i, any(st.pool), PLACES[g % 3]); if (learn.stage !== 'play' || !caughtAgain()) continue; n++;
    // One goes on standing there, the next runs off.
    const run = g % 3 === 2, turns = []; let was = m.yaw, sat = 0, seen = 0;
    for (let f = 0; f < 30 * 25 && C.round.caught < 2 && learn.stage === 'play' && view.q === q; f++) {
      if (run && f > 30) { const l = learn.lying[g % learn.lying.length]; if (l && !learn.fits().includes(l.text) && Math.hypot(l.x - p.x, l.z - p.z) > 4) go(l.x, l.z, 3); else stand(); }
      const dazed = m.stunT > 0; tick(); const by = turned(m.yaw - was); was = m.yaw; most = Math.max(most, by); if (by > FAST) jerk.push(`${q.id} ${(f / 30).toFixed(1)} s after: ${(by * 57.3).toFixed(0)} degrees at once`);
      // From a second after he lands to when he gets up, while he is in the picture: whoever runs on has him beside the camera in the end.
      if (dazed && f >= 36 && m.pos.z - p.z < CONFIG.camera.distance - 1.5) { sat++; if (to(p.x, p.z + CONFIG.camera.distance) < 1.05) seen++; }
      if (!dazed) turns.push(by);
      if (turns.length > 75) break;
    }
    if (sat && seen < sat) away.push(`${q.id}: ${seen} of ${sat}`);
    if (turns.length > 75) { up++; const sum = turns.reduce((a, b) => a + b, 0); round = Math.max(round, sum); if (sum > 1.9) spun.push(`${q.id}: ${(sum * 57.3).toFixed(0)} degrees`); }
    stand();
  }
  ok('as long as he sits it is his face and not his back', n > 30 && !away.length, `${n} times ${few(away)}`);
  ok('he never turns at a jerk', !jerk.length, `at the most ${(most * 57.3 * 30).toFixed(0)} degrees a second ${few(jerk)}`);
  ok('and does not spin round when he gets up', up > 20 && !spun.length, `${up} times, at the most ${(round * 57.3).toFixed(0)} degrees in two seconds and a half ${few(spun)}`);
  // Nothing of it may be left: not in the next round, not after another run, not in the ordinary game.
  const q = list[0], left = []; const fresh = (what) => { for (let i = 0; i < 20; i++) { tick(); if (m.yaw !== heads) { left.push(`${what}: ${(turned(m.yaw - heads) * 57.3).toFixed(0)} degrees beside it`); break; } } };
  /** So that there is something that could be left. */
  const sitting = (place) => { ask(q.kind, q.i, q.pool[0], place); caughtAgain(); wait(2); if (turned(m.yaw - heads) < 1) left.push(`${place}: he did not sit there turned round`); };
  sitting('forest'); bus.emit('restart'); fresh('begun again');
  sitting('beach'); learn.start(q.kind, 'city'); fresh('the next round');
  sitting('city'); learn.leave(); startEndless(); fresh('the ordinary game');
  // Dazed by a shield he stands there as he was, whoever runs round him.
  const mine = monster.fixedUpdate === ordinary; m.pos.set(p.x + 4, m.pos.y, p.z - 4); m.stunT = 3; tick(); const was = m.yaw; p.x += 3; p.z -= 8; for (let i = 0; i < 45; i++) tick();
  ok('another round, another run and the ordinary game begin as they always did', !left.length && mine && m.stunT > 1 && m.yaw === was, few(left));
}

if (doing('ready')) {
  console.log('\n== the first question, when the stones are still being built ==');
  const q = STEPS.numbers[0]; one = { kind: 'numbers', i: 0, id: q.pool[0] }; const left = [];
  for (const late of [0, 2, 4.5]) { C.setGrade(2); C.data.step.numbers = 0; stand(); view.ready = false; learn.start('numbers', 'forest'); wait(20, () => learn.stage === 'ready'); wait(late); view.ready = true; wait(10, () => learn.stage === 'play'); left.push(learn.left); }
  ok('his time begins when there is something to choose from', Math.max(...left) - Math.min(...left) < 0.6, left.map((x) => `${x.toFixed(1)} s`).join(', '));
}

/* ------------------------------------- the hand that wriggles free and hops */
if (doing('hop')) {
  console.log('\n== the hop, when he has had you, is not an answer ==');
  size(832, 384); const list = steps(['numbers', 'words']).filter((_, i) => i % 4 === 0), bad = [], where = { on: 0, back: 0, up: 0 }, wet = []; let n = 0;
  for (const near of [1.9, 2.2, 2.6, 3, 3.5, 4, 5, 6, 8]) for (let k = 0; k < Math.max(6, N >> 2); k++) {
    const st = list[k % list.length], q = ask(st.kind, st.i, any(st.pool), PLACES[k % 3]), o = learn.lying[k % learn.lying.length], c0 = C.round.caught, p = state.player.pos; if (!o) continue;
    for (let f = 0; f < 400 && C.round.caught === c0 && Math.hypot(o.x - p.x, o.z + near - p.z) > 0.25; f++) { go(o.x, o.z + near, Math.min(5, 1 + 2 * Math.hypot(o.x - p.x, o.z + near - p.z))); tick(); }
    if (q.misses || q.got.length || C.round.caught !== c0 || learn.stage !== 'play') continue;
    // Once, twice, three times: the hops add up.
    for (let t = 0; t < 3; t++) { const z = p.z; if (!caughtAgain()) break; n++; wait(1.5); const d = p.z - z; where[d < -0.5 ? 'on' : d > 0.5 ? 'back' : 'up']++; if (q.misses || q.got.length) { bad.push(`${q.id}, ${near} m in front of ${o.text}, caught ${t + 1} times: ${q.misses ? 'a miss' : 'taken'}`); break; } if (ctx.world.sampleGroundY(p.x, p.z) < -0.3) wet.push(`${p.x.toFixed(0)}, ${p.z.toFixed(0)}`); }
  }
  ok('nobody is thrown on to a stone, however near they stood, three times one after the other', n > 100 && !bad.length, `${n} times caught: ${where.on} hops on, ${where.back} back, ${where.up} straight up ${few(bad)}`);
  ok('nor into the water', !wet.length, few(wet));
}

console.log(`\n${count} checks, ${fails.length} failed`);
for (const f of fails) console.log('  - ' + f);
process.exit(fails.length ? 1 : 0);
