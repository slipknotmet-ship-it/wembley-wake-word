import { makeLearn, KINDS } from '../core/learn.js';
import { spotClear } from '../core/campaign.js';
import { CONFIG } from '../core/config.js';
import { landingZ, bandWarp, biomeAt, BIOME_NAMES } from '../world/biome.js';
import { createSigns } from '../entities/signs.js';
import { createLearnUI } from '../ui/learn.js';
import { createRest } from './rest.js';
import { stoneOf, roomOf, AWAY } from './stones.js';

/**
 * learn/play.js - Learn mode, being played.
 *
 * core/learn.js knows what is asked, entities/signs.js what it looks like, and
 * ui/learn.js what is written at the top of the screen. This is what is between
 * them: where a round is, where the signs are put down, what happens when one is
 * taken, how gentle the Protector is, and when it is time for a rest.
 *
 * It is the ordinary game underneath, with the field of emeems, the rocks and the
 * power-ups left out the way a level leaves them out. Nothing here runs until the
 * Learn card is opened, and everything it changes is put back by leave().
 */

/** The three places, and how many rounds in each before moving on. */
const PLACES = ['forest', 'beach', 'city'];
const ROUNDS_HERE = 2;
/** Half the width of the glade that is kept free of trees and bushes, metres. */
const GLADE = { forest: 17, beach: 18, city: 13 };
/** How near the hand has to come to the face of it before the emeem jumps into it. */
const TAKE = 1.6;
/**
 * His time. Every step of learn/steps.js says how many seconds somebody has who stands
 * there and thinks (`think`), and how fast he walks is what comes out of that: as far as
 * he is off, in the time that is left. So it is the same whether he was thrown back six
 * metres or twenty. Whoever has an answer and runs for it is not being timed any more:
 * he comes a little faster then, and never as fast as somebody who only walks.
 */
const REACH = 1.35;                 // metres from him to you when he has you
const SLOWEST = 0.35, FASTEST = 4.4, ON_THE_RUN = 1.25, RUN_MOST = 3.2;
/** Every time he had you over the same question you have a third longer, up to twice as long: somebody is thinking. */
const LONGER = 1 / 3, LONGEST = 2;
/** After a miss there are new stones to read, and never less than this much of the time to do it in. */
const AGAIN = 0.6;
/** Seconds after a miss until the rest comes up again, when the card has been read. */
const BREATH = 0.85;
/** From here on he walks faster when you run, so as not to get lost, but never as fast as you. */
const FAR_BEHIND = 26, KEEP_UP = 6.4;
const START_OFF = 24;               // metres off he is when a round begins
const OFF = 15, OFF_AGAIN = 11;     // how far he is thrown at least, by the last stone of a question and by one before
const DAZED = 2.6, CAUGHT = 3.4;    // seconds he sits at least
const ASIDE = 9;                    // metres he lands off you when he has had you
const KNOCK = 5;                    // what monster.js divides a shove by: see KNOCK_DAMP there
const LOOK_TIME = 3, LOOK_MORE = 0.5; // to look at three things that have to be remembered, and for every one more
const ONE_TIME = 1.5;               // for each of the numbers that are added up on the way
const SIDE = [-0.80, 0.98];         // how far out a stone may reach, as the camera sees it, and no further than this on any screen
const CLEAR = [8, 10, 108];         // and dots of the screen from the middle of it to the arrows, the same where the arrows reach up to the signs, and to the edge his picture is at

/** `next` is how long "4 + 6 = 10" stands there: somebody of seven is reading it. */
const TIMES = { ready: 0.35, cheer: 3.0, next: 1.5, veil: 0.35, lift: 0.5, yawn: 2.0, bed: 2.2 };

export function createLearn(ctx, { uiRoot, emeems, monster, cars, startRun }) {
  const { state, bus } = ctx;
  let store = null; try { store = window.localStorage; } catch { /* private mode */ }
  const core = makeLearn({ storage: store, seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0, now: () => Date.now() });

  /** What ui/learn.js writes. `rev` goes up whenever there is something new to write. */
  const view = { rev: 0, stage: 'off', q: null, say: '', sayT: 0, good: false, cheer: null, brave: 0, peek: 0, show: 0, veil: 0, card: '', dinner: null, idea: 0, last: false, place: 'forest', ready: false };
  const told = () => { view.rev++; };

  let on = false, signs = null, rest = null, made = null, warm = 0;
  let stage = 'off', t = 0, seed = 0, place = 0, here = 0, after = null, own = null, cap = SLOWEST, left = 0, had = 0, lag = 0, hop = 0, moves = 0, idle = 0, sits = 0, known = false;
  let faces = 0, looks = 0, holds = 0;                       // see facing()
  const lane = { x: 0, z: 0, w: 15, on: false };
  /** What lies about: { key, text, x, z, wait, out } */
  let lying = [];
  const _lo = { x: 0, y: 0, z: 0 }, _hi = { x: 0, y: 0, z: 0 }, _hits = [];
  const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
  const go = (s) => { stage = view.stage = s; t = 0; told(); };

  /* ---------------------------------------------------------------- places */
  /** Where the world must not put a tree or a bush while this is being played. */
  const laneX = (z) => lane.x + Math.sin((z - lane.z) / 34) * 5;
  function glade(x, z, r) {
    if (!lane.on) return false;
    const c = CONFIG.world.spawnClearRadius;
    // Ferns and pebbles are welcome: they are not as high as the writing.
    return r > c && Math.abs(x - laneX(z)) < lane.w + (r - c) * 0.5;
  }
  function pickPlace(i) {
    const name = PLACES[i % 3], far = 40 + Math.floor(rnd() * 14) * 32;
    const x = (rnd() < 0.5 ? -1 : 1) * far;
    return { name, x, z: name === 'forest' ? 220 + Math.floor(rnd() * 12) * 32 : name === 'beach' ? landingZ(x) + 6 : -722 + bandWarp(x) };
  }
  /** Is this still somewhere a round can be? Water, and what is round it, is not. */
  const dry = (z) => z > 70 || (z < -612 && z > -1010);

  function goTo(p) {
    state.spawn.x = p.x; state.spawn.z = p.z;
    lane.x = p.x; lane.z = p.z; lane.w = GLADE[p.name]; lane.on = true;
    view.place = p.name;
    here = 0;
  }

  /* ------------------------------------------------------------ in and out */
  /** Everything that has to be built, while the four pictures are being looked at. */
  function prepare() {
    if (made) return made;
    signs = createSigns(ctx, emeems.group);
    ctx.signs = signs;
    rest = createRest(monster.group);
    if (ctx.engine.addMover) ctx.engine.addMover(null, 0, () => signs.group);
    signs.swatch(); signs.group.visible = true;
    const r = ctx.renderer, ready = r.compileAsync ? r.compileAsync(signs.group, ctx.camera, ctx.scene) : Promise.resolve();
    signs.group.visible = false;
    made = Promise.resolve(ready).catch(() => {}).then(() => { view.ready = true; warm = 4; told(); });
    return made;
  }

  function start(choice, where) {
    prepare();
    if (!on) {
      on = true;
      ctx.campaign.leave();
      own = monster.fixedUpdate;
      monster.fixedUpdate = gentle;
      document.body.classList.add('learning');
    }
    state.mode = 'learn';
    state.threat.start = 0; state.threat.cap = 0; state.threat.speed = 0.6;
    state.pickups.enabled = new Set(); state.hazards.enabled = new Set();
    state.env.weather = 'clear'; state.env.time = 'day'; state.env.scene = '';
    cars.still = true;
    emeems.group.visible = false;
    // The shield that breaks when he has you is an old one of scratched red iron.
    // Edge on, and flying, it looks like a knife. Not in here.
    ctx.friends.group.visible = ctx.pickups.group.visible = false;
    seed = (core.rnd() * 4294967296) >>> 0;
    place = Math.max(0, PLACES.indexOf(where));
    core.start(choice);
    after = null; later = []; view.q = null; view.card = ''; view.veil = 0; view.cheer = null;
    goTo(pickPlace(place));
    bus.emit('restart');                         // a tap, so the screen may be filled; see main.js
  }
  /** Puts the game back as it was found. Before anybody else hears of the new run. */
  function leave() {
    if (!on) return;
    on = false;
    core.keep();
    monster.fixedUpdate = own; faces = 0;
    rest.reset(); signs.clear(true); signs.group.visible = false;
    lying = [];
    document.body.classList.remove('learning', 'resting');
    lane.on = false;
    cars.still = false;
    emeems.group.visible = ctx.pickups.group.visible = true;
    if (ctx.engine.isCinematic()) ctx.engine.setCinematic(null, null);
    stage = view.stage = 'off'; view.card = ''; view.q = null; view.veil = 0;
    told();
    if (state.mode !== 'learn') return;
    state.mode = 'endless';
    state.spawn.x = state.spawn.z = 0;
    state.env.time = 'day'; state.env.weather = 'clear';
    state.threat.start = 0; state.threat.cap = 99; state.threat.speed = 1;
    state.pickups.enabled = null; state.hazards.enabled = null;
  }
  bus.on('start', leave);
  bus.on('restart', () => { if (state.mode !== 'learn') leave(); });     // a level, straight from here
  bus.on('nav', (e) => { if (e && e.to !== 'learn') leave(); });
  document.addEventListener('visibilitychange', () => { if (on && document.visibilityState === 'hidden') core.keep(); });

  /** main.js, when a run stands ready: a first one, one after a move, or one begun again from the pause card. */
  function onRunStart() {
    ctx.campaign.status = 'idle'; ctx.campaign.objectives.length = 0;
    signs.clear(true); signs.group.visible = true; lying = [];
    rest.reset();
    document.body.classList.remove('resting');
    behind();
    lag = 0; hop = 0; faces = 0; later = []; thumb = -1;
    view.peek = 0; view.say = '';
    if (view.q && !view.q.done) { begin(view.q); return; }   // the same question, in a new place
    view.q = null;
    go(core.round && !core.round.over ? 'next' : 'round');
  }

  /** He begins well off, at your back. */
  function behind() {
    const m = state.monster, p = state.player.pos;
    for (let i = 0; i < 24; i++) {
      const a = (rnd() - 0.5) * 1.2, x = p.x + Math.sin(a) * START_OFF, z = p.z + Math.cos(a) * START_OFF;
      if (i < 23 && !spotClear(ctx.world, x, z, 1.1)) continue;
      m.pos.set(x, ctx.world.sampleGroundY(x, z), z); break;
    }
    m.vel.set(0, 0, 0); m.speed = SLOWEST;
  }

  /* ---------------------------------------------------------- the Protector */
  /** In place of his own step: his own step, and then a hand on his shoulder. */
  function gentle(dt, c) {
    const m = state.monster;
    if (stage === 'sleep' || stage === 'card') { m.vel.set(0, 0, 0); m.speed = 0; m.proximity = 0; faces = 0; return; }
    // The shield the power-ups have is exactly what is wanted: he is thrown back
    // and sits there, and nothing ends. So you always carry one.
    state.power.shield = 1;
    // By himself he would go at one pace all day. When he has far to come he may go faster than that, and back it goes.
    const pace = state.level.speed; state.level.speed = Math.max(pace, cap * 1.1);
    own(dt, c);
    state.level.speed = pace;
    if (state.power.shield < 1) gotYou();
    state.power.shield = 0;
    const d = m.distanceToPlayer, p = state.player.pos;
    // A tree may have stopped him half a way, and half a metre is two seconds of his. Then he sits a little longer.
    if (sits > 0 && m.stunT > 0 && m.stunT < 0.2 && (d - REACH) / SLOWEST < left) { sits -= dt; m.stunT = 0.2; }
    facing(dt, d);
    const v = state.player.vel; moves += ((Math.hypot(v.x, v.z) < 0.6 ? 0 : 1) - moves) * (1 - Math.exp(-4 * dt));
    if (stage === 'play' || stage === 'ready') {
      if (moves < 0.5 && (stage === 'play' || view.ready)) left = Math.max(0, left - dt);
      // From far behind he may hurry, and the last stretch he walks.
      const there = Math.min(FASTEST + (KEEP_UP - FASTEST) * Math.max(0, Math.min(1, (d - 14) / 12)), (d - REACH) / Math.max(0.3, left - m.stunT)), run = Math.min(RUN_MOST, there * ON_THE_RUN);
      const k = Math.max(0, Math.min(1, (d - FAR_BEHIND) / 8)) * moves;
      cap = Math.max(SLOWEST, there + (run - there) * moves); cap += (KEEP_UP - cap) * k;
    } else cap = SLOWEST;                            // between two questions there is nothing to be in time for
    m.speed = Math.min(m.speed, cap);
    // Nobody is ever breathing down your neck: no wide eyes, no wide lens, no red edges.
    m.proximity = Math.min(m.proximity, 0.3);
  }
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  /**
   * He sits there facing you, which is the way the camera looks, rather surprised. His own step
   * sets him back every time to the way he was going, and that is with his back to you; so how
   * far he has turned is kept here. When he gets up he goes on looking at you until his own
   * turning round has brought him there as well, or he would show his back once more in between.
   */
  function facing(dt, d) {
    const m = state.monster, p = state.player.pos, dazed = m.stunT > 0 && (faces === 1 || (m.stunT > 0.5 && d < 14));
    if (!dazed && !faces) return;
    const his = m.yaw, you = Math.atan2(m.pos.x - p.x, m.pos.z - p.z - 4);
    if (dazed) { if (!faces) looks = his; faces = 1; holds = 1.5; }
    else if (faces === 1 && ((holds -= dt) <= 0 || Math.abs(wrap(his - you)) < 0.5)) faces = 2;
    const turn = wrap((faces === 1 ? you : his) - looks), most = (dazed ? 9 : 4) * dt;
    looks += Math.max(-most, Math.min(most, turn * (1 - Math.exp(-7 * dt))));
    if (faces === 2 && Math.abs(wrap(his - looks)) < 0.02) faces = 0; else m.yaw = looks;
  }
  function shove(ax, az, metres, seconds) {
    const m = state.monster;
    m.knockX = ax * metres * KNOCK; m.knockZ = az * metres * KNOCK;
    m.stunT = Math.max(m.stunT, seconds); m.speed = 0;
  }
  /** A right answer: he is pushed back the way he came, and after the last one he sits down. */
  function pushBack(metres, seconds) {
    const m = state.monster, p = state.player.pos, dx = m.pos.x - p.x, dz = m.pos.z - p.z, d = Math.hypot(dx, dz) || 1;
    if (d > 34) return;
    // Six stones of one question are six pushes, and he would be too far off to be in time for the next one.
    shove(dx / d, dz / d, Math.min(metres, Math.max(0, START_OFF - d)), seconds);
  }
  /** How far off he is now, from where he stops. */
  const off = () => Math.hypot(state.monster.pos.x - state.player.pos.x, state.monster.pos.z - state.player.pos.z);
  /** All of the time there is for this question, or for the next stone of it. */
  const time = () => (view.q ? view.q.think * Math.min(LONGEST, 1 + had * LONGER) : 12);
  /**
   * Which way the hand hops when it has wriggled free: on, unless the stones begin there; then
   * back, if nothing is in the way; or else straight up. Whoever stands in front of them and is
   * still reading has not answered yet.
   */
  function wayOut() {
    const p = state.player.pos; let on = true, back = spotClear(ctx.world, p.x, p.z + 2.2, 0.8);
    for (const o of lying) {
      const dx = Math.max(0, Math.abs(o.x - p.x) - Math.max(0, o.half - 1.1)), dz = o.z - p.z;
      if (Math.hypot(dx, dz) < 6.5) on = false;
      if (Math.hypot(dx, dz - Math.max(0, Math.min(2.6, dz))) < TAKE + 0.4) back = false;
    }
    return on ? -1 : back ? 1 : 0;
  }
  /** He had you. The hand wriggles out from under him, and he lands on his bottom beside the path. */
  function gotYou() {
    const m = state.monster, p = state.player.pos;
    core.caught();
    // Whoever has forgotten them and stands there would never see them again, but for a wrong one taken on purpose.
    const q = view.q; if (q && !q.done && (q.what === 'mem' || q.what === 'back')) view.peek = LOOK_TIME + LOOK_MORE * Math.max(0, q.look.length - 3);
    const room = (s) => { let n = 0; for (let d = 1.5; d <= 6; d += 1.5) if (spotClear(ctx.world, p.x + s * d, p.z - d * 0.5, 0.9)) n++; else break; return n; };
    const s = room(1) >= room(-1) ? 1 : -1;
    // He sits there as long as it takes, so that at his slowest he is not back before the time is up.
    had++; left = time(); sits = 5;
    shove(s * 0.9, -0.44, ASIDE, Math.max(CAUGHT, left - (ASIDE - REACH) / SLOWEST));
    state.camera.shake = 0.3;
    hop = 0.55;                                  // see the wriggle in update()
    view.say = 'Wriggle free!'; view.sayT = 1.8; view.good = true; told();
  }

  /* -------------------------------------------------------- where signs lie */
  const camZ = () => state.player.pos.z + CONFIG.camera.distance;
  /** Nothing solid between the camera and the face of it. */
  function inSight(x, z) {
    const cx = state.player.pos.x, cy = CONFIG.camera.height, cz = camZ();
    for (let i = 3; i < 12; i++) {
      const k = i / 12, px = cx + (x - cx) * k, py = cy + (1.1 - cy) * k, pz = cz + (z - cz) * k;
      _lo.x = px - 0.5; _hi.x = px + 0.5; _lo.y = py - 0.5; _hi.y = py + 0.5; _lo.z = pz - 0.5; _hi.z = pz + 0.5;
      if (ctx.world.queryAABB(_lo, _hi, _hits).length) return false;
    }
    return true;
  }
  /** Does the way from the camera to there lead through this box, or as good as through, past its very corner? */
  const CORNER = 0.3;
  function across(cx, cy, cz, x, y, z, b) {
    let t0 = 0, t1 = 1;
    for (let i = 0; i < 3; i++) {
      const a = i === 0 ? cx : i === 1 ? cy : cz, d = (i === 0 ? x : i === 1 ? y : z) - a, lo = (i === 0 ? b.min.x : i === 1 ? b.min.y : b.min.z) - CORNER, hi = (i === 0 ? b.max.x : i === 1 ? b.max.y : b.max.z) + CORNER;
      if (Math.abs(d) < 1e-6) { if (a < lo || a > hi) return false; continue; }
      const u = (lo - a) / d, v = (hi - a) / d;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    }
    return t0 <= t1;
  }
  /**
   * Is a house, or its front steps, in front of any of it? You see past a tree, and round
   * a crate in a step or two, but what is behind a corner of a house is simply not there.
   * Nor may one stand between the hand and the middle of it: it is run to in a straight line.
   */
  function housed(x, z, half) {
    const cx = state.player.pos.x, cy = CONFIG.camera.height, cz = camZ();
    _lo.x = Math.min(cx, x - half) - 0.3; _hi.x = Math.max(cx, x + half) + 0.3; _lo.y = 0.05; _hi.y = cy; _lo.z = z - 0.3; _hi.z = cz;
    ctx.world.queryAABB(_lo, _hi, _hits);
    for (const b of _hits) {
      if (!b.home) continue;
      if (across(cx, 0.5, state.player.pos.z, x, 0.5, z, b)) return true;
      for (let k = -3; k <= 3; k++) if (across(cx, cy, cz, x + k / 3 * half, 0.8, z, b)) return true;      // a bay window is a metre wide
    }
    return false;
  }
  const sides = [0, 0];
  let thumb = -1;
  /** Where the arrows end, if there are any. Asked once, and again when the phone is turned. */
  function thumbs() {
    if (thumb >= 0) return thumb;
    thumb = 0;
    for (const b of document.querySelectorAll('.emtc-pad .emtc-btn')) thumb = Math.max(thumb, b.getBoundingClientRect().right);
    return thumb;
  }
  window.addEventListener('resize', () => { thumb = -1; });
  /** What is left of the picture between the arrows and his own. */
  let mid = 0;                                               // where the middle of the lane is in it
  function free() {
    const whole = 1 / ctx.camera.projectionMatrix.elements[0], half = whole - 0.14, px = 2 * whole / (window.innerWidth || 844), pad = thumbs();
    sides[0] = Math.max(SIDE[0], -half, pad ? (pad + CLEAR[window.innerHeight < 384 ? 1 : 0]) * px - whole : -9); sides[1] = Math.min(SIDE[1], half, whole - CLEAR[2] * px);
  }
  function picture(need) {
    free();
    const p = state.player.pos;
    // And no wider than the glade, past which there are trees and houses, as long as there is room for all of them.
    mid = (laneX(p.z - 12) - p.x) / 17.5; const wide = (lane.w - 1) / 17.5, a = Math.max(sides[0], mid - wide), b = Math.min(sides[1], mid + wide);
    // When there is not, a little past it, and a word needs more than a figure.
    need = Math.min(sides[1] - sides[0], need); const more = Math.max(0, need - (b - a)) / 2, edge = Math.max(sides[0], Math.min(a - more, sides[1] - need));
    sides[1] = Math.min(sides[1], Math.max(b + more, edge + need)); sides[0] = edge;
  }
  /**
   * The picture shared out: every stone gets a strip as wide as it is, and what is left
   * over goes in between. Two or three stay near the middle, seven take all of it.
   */
  const AIR = 0.10;
  function strips(texts, dress) {
    const w = texts.map((s) => roomOf(s, dress)), need = w.reduce((x, y) => x + y, 0);
    // Past the lane are houses. For air between them it does not go there, only for what has to be had.
    picture(need * 0.95 + AIR / 2 * (texts.length - 1));
    const have = sides[1] - sides[0], tight = Math.min(1, have / need), air = texts.length > 1 ? Math.min(AIR, Math.max(0, have - need) / (texts.length - 1)) : 0;
    const all = need * tight + air * (texts.length - 1); let x = Math.max(sides[0], Math.min(sides[1] - all, mid - all / 2));
    // Where there is not enough room they come up a step or two further off, and are smaller.
    const back = Math.min(3, AWAY * (1 / tight - 1));
    return w.map((v) => { const s = { c: x + v * tight / 2, w: v * tight, air, back }; x += v * tight + air; return s; });
  }
  /**
   * A place ahead of you for one more: in the picture, clear of your thumbs and
   * of everything solid, not behind another sign and not so close to one that
   * you would take both. What cannot be had is given up from the back of that
   * list, so there always is a place. Behind a house is the very last of it.
   *
   * `row` is the strips of the picture when they all go down at once, and `slot`
   * which of them this one should be in, and then none can hide another.
   */
  function spot(at, lead, half, row = null, slot = 0) {
    const p = state.player.pos, v = state.player.vel, n = Math.max(0, Math.ceil((half - 1.1) / 0.9));
    if (!row) picture(1.2);
    const wish = row ? Math.max(0.012, Math.min(0.035, row[slot].air * 0.4)) : 0.02;
    let best = -99;
    for (let i = 0; i < 160; i++) {
      const loose = !row || i > 80;
      let dz = 0, deep = 1, w = 0, side = 0, cx = 0, x = 0, z = 0, apart = 9, by = 99;
      // A gap in the picture costs nothing to look for, and to ask what stands there does. So first the gap.
      for (let j = i % 4 ? 0 : 19; j < 20; j++) {          // now and then just anywhere, or there is no choice left
        // Neighbours are not the same distance away, so there is a way between any two of them. The outermost
        // are on the nearer line, or whoever ran to one of them would stand in front of the houses.
        dz = (!row || i > 40 ? 8.5 + rnd() * (row && i > 80 ? 12 : 7) : (Math.min(slot, row.length - 1 - slot) % 2 ? 11 : 8.5) + rnd() * 2.5) + (row ? row[slot].back : 0) + lead; deep = dz + CONFIG.camera.distance; w = half / deep;
        side = loose ? sides[0] + w + Math.max(0, sides[1] - sides[0] - 2 * w) * rnd() : row[slot].c + (rnd() - 0.5) * (i > 40 ? 0.10 + row[slot].air : row[slot].air * 0.6);
        cx = p.x + Math.max(-2, Math.min(2, v.x * 0.3)); x = cx + side * deep; z = p.z - dz;
        apart = 9; by = 99;
        for (const o of lying) {
          const far = Math.max(4, camZ() - o.z);
          apart = Math.min(apart, Math.abs((o.x - cx) / far - side) - o.half / far - w); by = Math.min(by, Math.hypot(Math.max(0, Math.abs(o.x - x) - o.half - half), o.z - z));
        }
        // Those still to come have their strips too.
        if (row && loose) for (let k = slot + 1; k < row.length; k++) apart = Math.min(apart, Math.abs(row[k].c - side) - row[k].w / 2 - w);
        if (apart >= wish) break;
      }
      // Nothing may stand in it, from one end to the other.
      let clear = true; for (let k = -n; clear && k <= n; k++) clear = spotClear(ctx.world, x + (n ? k / n * (half - 1.1) : 0), z, 1.15);
      if (!clear) continue;
      // In the picture there is to be air between them, where there is any to be had; and the last thing
      // that is given up, but for a house, is that no stone hides the edge of another.
      let score = 1 + Math.min(1, by / 2) * 5 + Math.max(0, Math.min(1, 1 + (apart - wish) / 0.08)) * 4 - Math.min(6, Math.max(0, -apart) * 300) - Math.max(0, -apart) * 60;
      if (inSight(x, z)) score += 3;
      const out = Math.abs(x - laneX(z)) - (lane.w - 1); if (out > 0) score -= Math.min(2, out * 0.3);
      if (score > best && housed(x, z, half)) score -= 40;
      if (score > best) { best = score; at.x = x; at.z = z; }
      if (score >= 12.99) break;
    }
    // Not one place where nothing stands. In a street that is no place for a round, see lay().
    if (best < -90 && !town()) { at.x = p.x + (rnd() - 0.4) * 8; at.z = p.z - 11 - lead; }
    return best;
  }
  const _at = { x: 0, z: 0 };
  const town = () => view.place === 'city';
  /**
   * Puts one down. Whoever has run round the corner into the next block has a row of houses
   * in front of them, and no stone there could be seen. That is nobody's fault either: the
   * same question in another street, as at the river.
   */
  function lay(text, wait = 0, from = null, lead = 0, row = null, slot = 0) {
    const dress = view.q.dress, half = stoneOf(text, dress).half[0];
    if (spot(_at, lead, half, row, slot) < -10 && town()) { if (stage !== 'veil') veil(shiftOver); return null; }
    const o = { text, x: _at.x, z: _at.z, half, key: signs.put(text, _at.x, _at.z, wait, from, dress), age: 0, lost: 0 };
    lying.push(o);
    return o;
  }
  const lead = () => Math.max(0, -state.player.vel.z) * 0.45;
  /** The rest of the help: what fits is rocking a little. */
  function nudge() {
    const q = view.q, fits = q && q.hint >= 2 ? core.fits(q) : [];
    for (const o of lying) signs.nudge(o.key, fits.includes(o.text));
  }
  /** All of them in front of you, each in a strip of the picture of its own; but not those that lie there already. */
  function layAll(f = view.q.field, out = '', hand = null) {
    const row = strips(f, view.q.dress), there = lying.map((o) => o.text);
    // `out` is the one you had: its sweet jumps out of the hand, and its stone is the first.
    f.forEach((s, i) => { if (stage === 'veil') return; const k = there.indexOf(s), had = hand && s === out; if (k < 0) lay(s, had ? 0 : i * 0.09, had ? hand : null, lead(), row, i); else there.splice(k, 1); if (had) hand = null; });
    nudge();
  }
  /**
   * After one that was not wanted. All of them go under for a breath, so that there is
   * nothing to look at but the card, and come up again in front of you, in another
   * order. What was beside you would be under your thumb by now; and whoever just runs
   * along the row finds that there is no row. The sweet in the hand hops out on to
   * its new place.
   */
  function shuffle(o, q) {
    for (const l of lying) signs.sink(l.key);
    lying = []; later = [];
    const stone = signs.all.find((x) => x.key === o.key), tone = stone && stone.tone, g = state.player.grabPoint;
    // All of them at the same moment, from where you are by then. One that comes before the others is
    // laid by a guess of where you will be, and where that was wrong it lies in front of another.
    later.push({ t: BREATH, run: () => {
      if (view.q !== q || q.done || stage !== 'play') return;
      // Whoever ran to the outermost one stands before the houses, and has half a street in the picture.
      picture(0); core.fewer(q, (sides[1] - sides[0]) / 0.8, o.text);
      layAll(core.row(q.field), o.text, { x: g.x, y: g.y, z: g.z, tone });
    } });
  }
  function pull(o) { const i = lying.indexOf(o); if (i >= 0) lying.splice(i, 1); }

  /* ---------------------------------------------------------------- a sign */
  function taken(o) {
    known = true;
    const q = view.q, p = state.player.pos, a = core.take(o.text);
    signs.give(o.key, a.ok ? 0 : BREATH); pull(o);
    if (a.ok) {
      // The ordinary sound and the ordinary snap of the fingers.
      const s = signs.all.find((x) => x.key === o.key);
      bus.emit('collect', { position: s ? s.from.clone() : p.clone(), color: 0xffffff, score: 0, kind: 'emeem', points: 1, perch: false, learn: true });
      had = 0; left = time();
      if (a.done) pushBack(Math.max(7, Math.min(11, OFF - off())), DAZED); else pushBack(Math.max(3.5, Math.min(9, OFF_AGAIN - off())), 1.2);
      view.say = ''; view.peek = 0;
    } else {
      // Out of the hand again and off over the grass.
      ctx.audio.jump({});
      shuffle(o, q); left = Math.max(left, time() * AGAIN);
      view.say = a.say; view.sayT = 2.2 + Math.max(0, a.say.length - 18) * 0.06; view.good = false;
      // The eye is down in the grass just then, and "Look again" must never stand over empty boxes.
      if (q.what === 'mem' || q.what === 'back') view.peek = view.sayT = 3 + 0.4 * Math.max(0, q.look.length - 4);
    }
    if (a.ok && !a.done) for (const s of a.add) if (stage === 'play') lay(s, 0.1, null, lead());
    nudge();
    told();
    if (a.done) { for (const l of lying) signs.sink(l.key); lying = []; view.good = true; go('done'); }
  }
  let later = [];

  /* ----------------------------------------------------------- every frame */
  function update(dt) {
    t += dt;
    const p = state.player, s = signs;
    core.tick(stage === 'sleep' || stage === 'card' ? 0 : dt);
    if (view.sayT > 0) { view.sayT -= dt; if (view.sayT <= 0) { view.say = ''; told(); } }
    if (view.peek > 0) { view.peek -= dt; if (view.peek <= 0) told(); }
    // What is run may throw the whole list away, when it is off to another street.
    for (let i = later.length - 1, all = later; i >= 0 && all === later; i--) { later[i].t -= dt; if (later[i].t <= 0) { const f = later[i]; later.splice(i, 1); f.run(); } }
    if (hop > 0) {
      // Three quick twists and a little jump, out of his way and never on to a stone.
      if (hop === 0.55) { p.vel.y = Math.max(p.vel.y, 5.2); p.vel.z += 4 * wayOut(); p.grounded = false; }
      hop = Math.max(0, hop - dt);
      p.yaw += Math.sin(hop * 34) * 0.16;
    }

    if (stage === 'round' || stage === 'next') { free(); core.room = sides[1] - sides[0]; }
    if (stage === 'round') {
      const R = core.nextRound(); void R;
      view.q = core.ask(); view.cheer = null; lying = []; had = 0;
      begin(view.q);
    } else if (stage === 'next') {
      const q = core.ask();
      if (q) { view.q = q; had = 0; begin(q); } else {
        view.cheer = core.endRound(); view.brave = core.data.brave; here++;
        ctx.audio.levelup({});
        pushBack(9, TIMES.cheer + 1.5);
        signs.shower(p.pos, p.vel);
        go('cheer');
      }
    } else if (stage === 'look') {
      const q = view.q, one = q.what === 'tally', n = q.look.length;
      // Numbers that are added up on the way come one after the other, things to remember all at once.
      if (one && Math.min(n - 1, Math.floor(t / ONE_TIME)) !== view.show) { view.show++; told(); }
      if (t >= (one ? n * ONE_TIME : LOOK_TIME + LOOK_MORE * Math.max(0, n - 3))) go('ready');
    }
    else if (stage === 'ready') { if (t >= TIMES.ready && (view.ready || t > 5)) { lying = []; layAll(); if (stage !== 'veil') go('play'); } }
    else if (stage === 'play') roam(dt);
    else if (stage === 'done') { if (t >= TIMES.next) go('next'); }
    else if (stage === 'cheer') { if (t >= TIMES.cheer) { if (core.breakDue()) veil(toBed); else if (here >= ROUNDS_HERE || (view.place !== 'forest' && p.pos.z < state.spawn.z - 34)) veil(moveOn); else go('round'); } }
    else if (stage === 'veil') {
      view.veil = Math.min(1, t / TIMES.veil);
      if (view.veil >= 1) { const f = after; after = null; f(); }
    } else if (stage === 'sleep') sleeping();
    // Run right out of the place: another one, with the same question. Also while the card is being read or there
    // is a cheer: three seconds at a run are enough to be in the river, and then somebody sits in a canoe.
    if (on && ROAMING.has(stage) && !dry(p.pos.z)) veil(stage !== 'cheer' ? shiftOver : core.breakDue() ? toBed : moveOn);
    // Coming up from behind the veil, whatever is going on by then.
    if (stage !== 'veil' && view.veil > 0) view.veil = Math.max(0, view.veil - dt / TIMES.lift);

    s.update(dt, p.grabPoint);
  }
  /** Stands on the card, and his time begins. What has to be remembered is looked at first. */
  function begin(q) { view.show = 0; idle = 0; left = time(); go(q.look && !q.got.length ? 'look' : 'ready'); }
  const ROAMING = new Set(['look', 'ready', 'play', 'done', 'cheer']);
  function veil(f) { after = f; for (const l of lying) signs.sink(l.key); lying = []; later = []; go('veil'); }
  function moveOn() { place = (place + 1) % 3; if (place === 0) state.env.time = state.env.time === 'day' ? 'dusk' : 'day'; goTo(pickPlace(place)); startRun(); view.veil = 1; }
  function shiftOver() { goTo(pickPlace(place)); startRun(); view.veil = 1; }

  /** From the hand to the stone: to the nearest place of it, for a long one is not a point. */
  function reach(o, dx, dz) {
    const s = o.half > 1.1 ? signs.find(o.key) : null, c = s ? Math.cos(s.yaw) : 1, n = s ? Math.sin(s.yaw) : 0;
    return Math.hypot(Math.max(0, Math.abs(dx * c - dz * n) - Math.max(0, o.half - 1.1)), dx * n + dz * c);
  }
  let looked = 0;
  function roam(dt) {
    const p = state.player.pos, v = state.player.vel;
    let near = null, dist = 1e9;
    // Behind the corner of a house by now? One of them is asked every frame, in turn.
    const turn = looked = (looked + 1) % Math.max(1, lying.length);
    // Out of the picture, or beside you and under one of your thumbs.
    const edge = Math.min(1.15, 0.92 / ctx.camera.projectionMatrix.elements[0]);
    for (let i = lying.length - 1; i >= 0; i--) {
      const o = lying[i], dx = o.x - p.x, dz = o.z - p.z, d = reach(o, dx, dz);
      o.age += dt;
      if (d < dist) { dist = d; near = o; }
      // Behind you, or out of the picture for a while: it comes up again in front.
      const off = camZ() - o.z, side = (o.x - p.x) / Math.max(1, off);
      if (i === turn) o.hid = town() && housed(o.x, o.z, o.half * 0.5);
      o.lost = o.hid || Math.abs(side) > edge || dz < -26 || (off < 10.5 && (side < -0.72 || side > 0.95)) ? o.lost + dt : 0;
      // Not the one that is being taken in this very frame.
      if (d >= TAKE && (dz > 1.4 || o.lost > 0.9)) { signs.sink(o.key); pull(o); later.push({ t: 0.15, run: again(o.text, view.q) }); }
    }
    // What the claw opens for: see player.js.
    const s = state.player;
    s.hasNearestEmeem = !!near; s.nearestEmeemDist = near ? Math.max(0, dist - 0.6) : Infinity;
    if (near) { s.nearestEmeem.set(near.x, 0.7, near.z); if (dist < TAKE && near.age > 0.45) taken(near); }
    // Somebody who has never yet taken one, and stands there: nobody has told them what the stones are for.
    if (!known && !core.data.rounds && !view.say) {
      idle = state.input.x || state.input.z ? 0 : idle + dt;
      if (idle > time() * 0.5) { idle = 0; view.say = 'Run to one!'; view.sayT = 2.6; view.good = true; told(); }
    }
    // Shut in by houses on every side: nowhere to go is nobody's fault.
    lag = Math.abs(state.input.x) + Math.abs(state.input.z) > 0.3 && Math.hypot(v.x, v.z) < 0.6 ? lag + dt : 0;
    if (stage === 'play' && lag > 3) { lag = 0; veil(shiftOver); }
  }
  const again = (text, q) => () => { if (view.q === q && !q.done && stage === 'play' && q.field.filter((x) => x === text).length > lying.filter((l) => l.text === text).length) { lay(text, 0, null, lead()); nudge(); } };

  /* ------------------------------------------------------------- the break */
  const _pos = { x: 0, y: 0, z: 0 }, _look = { x: 0, y: 0, z: 0 };
  function toBed() {
    // Evening, and he is standing there in front of you, and cannot keep his eyes open.
    goTo(pickPlace(place)); state.env.time = 'dusk';
    startRun();
    const p = state.player.pos, m = state.monster;
    document.body.classList.add('resting');
    signs.clear(true);
    p.y = ctx.world.sampleGroundY(p.x, p.z); state.player.vel.set(0, 0, 0);
    m.pos.set(p.x - 0.4, ctx.world.sampleGroundY(p.x - 0.4, p.z - 4.4), p.z - 4.4); m.vel.set(0, 0, 0); m.yaw = Math.PI - 0.25; m.proximity = 0;
    const V = ctx.THREE.Vector3;
    _pos.v = (_pos.v || new V()).set(p.x + 1.1, 1.75, p.z + 4.3); _look.v = (_look.v || new V()).set(p.x + 1.35, 1.15, p.z - 3.2);
    ctx.engine.setCinematic(_pos.v, _look.v, 50);
    view.dinner = core.dinner(); view.idea = Math.floor(rnd() * 4); view.last = core.isLast; view.veil = 1;
    go('sleep');
  }
  function sleeping() { if (t >= TIMES.yawn + TIMES.bed) { view.card = view.last ? 'night' : 'break'; if (view.last) { state.env.time = 'night'; core.rested(); } go('card'); } }
  /** From the card. */
  function oneMore() { if (stage !== 'card' || !core.oneMore()) return; ctx.engine.setCinematic(null, null); view.card = ''; place = (place + 1) % 3; state.env.time = 'dusk'; goTo(pickPlace(place)); bus.emit('restart'); }
  function goodNight() {
    if (stage !== 'card') return;
    if (view.card === 'break') { core.rested(); state.env.time = 'night'; view.card = 'night'; told(); return; }
    bus.emit('nav', { to: 'menu' });
  }

  /** After everybody has been posed for this frame. */
  function late(dt) {
    // Drawn for three frames under the ground behind the four pictures: what casts
    // a shadow has a shader for that as well, and the pictures have to be sent up.
    if (warm > 0) { warm--; if (!on) { signs.swatch(state.player.pos); signs.group.visible = warm > 0; } }
    if (on && rest) {
      const m = state.monster, still = stage === 'sleep' || stage === 'card';
      const wide = stage === 'sleep' ? Math.sin(Math.PI * Math.max(0, Math.min(1, (t - 0.45) / (TIMES.yawn - 0.45)))) : 0;
      rest.pose(dt, still ? (stage === 'card' || t > TIMES.yawn ? 'sleep' : '') : m.stunT > 0.35 ? 'sit' : '', wide);
      if (still) { state.input.x = state.input.z = 0; state.input.jump = state.input.jumpPressed = false; }
    }
    ui.update(dt);
  }

  const api = {
    core, view, start, leave, prepare, onRunStart, update, late, glade, oneMore, goodNight,
    get on() { return on; }, get stage() { return stage; }, get lying() { return lying; }, get signs() { return signs; }, get cap() { return cap; }, get left() { return left; }, time,
    /** For the suites: what would be right now, by name. */
    fits: () => (view.q ? core.fits(view.q) : []),
    placeName: () => BIOME_NAMES[biomeAt(state.player.pos.x, state.player.pos.z)],
    KINDS,
  };
  const ui = createLearnUI(uiRoot, ctx, api);
  return api;
}
