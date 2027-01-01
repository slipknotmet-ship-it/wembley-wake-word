import { makeLearn, KINDS } from '../core/learn.js';
import { spotClear } from '../core/campaign.js';
import { CONFIG } from '../core/config.js';
import { landingZ, bandWarp, biomeAt, BIOME_NAMES } from '../world/biome.js';
import { createSigns } from '../entities/signs.js';
import { createLearnUI } from '../ui/learn.js';
import { createRest } from './rest.js';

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
/** How near the hand has to come before the emeem jumps into it. */
const TAKE = 1.6;
/** His walk, metres a second: on the first step, and what every step adds. You do 7.2. */
const PACE = 1.35, PACE_STEP = 0.12, PACE_MOST = 2.8;
/** Every time he had you over the same question he comes back slower: somebody is thinking. */
const PATIENCE = 0.62;
/** And while you stand there and think he only creeps. */
const THINKING = 0.5;
/** Seconds after a miss until the rest comes up again, when the card has been read. */
const BREATH = 0.85;
/** From here on he walks faster, so as not to get lost, but never as fast as you. */
const FAR_BEHIND = 20, KEEP_UP = 6.4;
const START_OFF = 24;               // metres off he is when a round begins
const DAZED = 3.2, CAUGHT = 5;      // seconds he sits
const KNOCK = 5;                    // what monster.js divides a shove by: see KNOCK_DAMP there
const LOOK_TIME = 3;                // to look at what has to be remembered
const SIDE = [-0.70, 0.86];         // how far out a sign may be, as the camera sees it, and no further than this on any screen
const CLEAR = [8, 10, 108];         // and dots of the screen from the middle of it to the arrows, the same where the arrows reach up to the signs, and to the edge his picture is at

/** `next` is how long "4 + 6 = 10" stands there: somebody of seven is reading it. */
const TIMES = { ready: 0.35, cheer: 3.0, next: 1.5, veil: 0.35, lift: 0.5, yawn: 2.0, bed: 2.2 };

export function createLearn(ctx, { uiRoot, emeems, monster, cars, startRun }) {
  const { state, bus } = ctx;
  let store = null; try { store = window.localStorage; } catch { /* private mode */ }
  const core = makeLearn({ storage: store, seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0, now: () => Date.now() });

  /** What ui/learn.js writes. `rev` goes up whenever there is something new to write. */
  const view = { rev: 0, stage: 'off', q: null, say: '', sayT: 0, good: false, cheer: null, brave: 0, peek: 0, veil: 0, card: '', dinner: null, idea: 0, last: false, place: 'forest', ready: false };
  const told = () => { view.rev++; };

  let on = false, signs = null, rest = null, made = null, warm = 0;
  let stage = 'off', t = 0, seed = 0, place = 0, here = 0, after = null, own = null, cap = PACE, had = 0, lag = 0, hop = 0, still = 1, idle = 0, known = false;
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
    monster.fixedUpdate = own;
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
    lag = 0; hop = 0; later = []; thumb = -1;
    view.peek = 0; view.say = '';
    if (view.q && !view.q.done) { go('ready'); return; }   // the same question, in a new place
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
    m.vel.set(0, 0, 0); m.speed = PACE;
  }

  /* ---------------------------------------------------------- the Protector */
  /** In place of his own step: his own step, and then a hand on his shoulder. */
  function gentle(dt, c) {
    const m = state.monster;
    if (stage === 'sleep' || stage === 'card') { m.vel.set(0, 0, 0); m.speed = 0; m.proximity = 0; return; }
    // The shield the power-ups have is exactly what is wanted: he is thrown back
    // and sits there, and nothing ends. So you always carry one.
    state.power.shield = 1;
    own(dt, c);
    if (state.power.shield < 1) gotYou();
    state.power.shield = 0;
    const d = m.distanceToPlayer, p = state.player.pos;
    if (m.stunT > 0.5 && d < 14) {
      // He sits there facing you, which is the way the camera looks, rather surprised.
      const turn = Math.atan2(m.pos.x - p.x, m.pos.z - p.z - 4) - m.yaw;
      m.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-6 * dt));
    }
    const v = state.player.vel; still += ((Math.hypot(v.x, v.z) < 0.6 ? THINKING : 1) - still) * (1 - Math.exp(-3 * dt));
    cap = Math.min(PACE_MOST, PACE + PACE_STEP * (core.round ? core.round.step : 0)) * Math.max(0.3, PATIENCE ** had) * still;
    const k = Math.max(0, Math.min(1, (d - FAR_BEHIND) / 8));
    m.speed = Math.min(m.speed, cap + (KEEP_UP - cap) * k);
    // Nobody is ever breathing down your neck: no wide eyes, no wide lens, no red edges.
    m.proximity = Math.min(m.proximity, 0.3);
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
    shove(dx / d, dz / d, metres, seconds);
  }
  /** He had you. The hand wriggles out from under him, and he lands on his bottom beside the path. */
  function gotYou() {
    const m = state.monster, p = state.player.pos;
    core.caught();
    const room = (s) => { let n = 0; for (let d = 1.5; d <= 6; d += 1.5) if (spotClear(ctx.world, p.x + s * d, p.z - d * 0.5, 0.9)) n++; else break; return n; };
    const s = room(1) >= room(-1) ? 1 : -1;
    shove(s * 0.9, -0.44, 6.5, CAUGHT); had++;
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
  const sides = [0, 0];
  let room = 0.185, thumb = -1;
  /** Where the arrows end, if there are any. Asked once, and again when the phone is turned. */
  function thumbs() {
    if (thumb >= 0) return thumb;
    thumb = 0;
    for (const b of document.querySelectorAll('.emtc-pad .emtc-btn')) thumb = Math.max(thumb, b.getBoundingClientRect().right);
    return thumb;
  }
  window.addEventListener('resize', () => { thumb = -1; });
  /** What is left of the picture between the arrows and his own. */
  function free() {
    const whole = 1 / ctx.camera.projectionMatrix.elements[0], half = whole - 0.14, px = 2 * whole / (window.innerWidth || 844), pad = thumbs();
    sides[0] = Math.max(SIDE[0], -half, pad ? (pad + CLEAR[window.innerHeight < 384 ? 1 : 0]) * px - whole : -9); sides[1] = Math.min(SIDE[1], half, whole - CLEAR[2] * px);
  }
  function picture(n) {
    free();
    const p = state.player.pos;
    // And no wider than the glade, past which there are trees and houses, as long as there is room for all of them.
    const mid = (laneX(p.z - 12) - p.x) / 17.5, wide = (lane.w - 1) / 17.5, a = Math.max(sides[0], mid - wide), b = Math.min(sides[1], mid + wide);
    // When there is not, a little past it, and two figures on a stone need more than one.
    const need = Math.min(sides[1] - sides[0], room * n), more = Math.max(0, need - (b - a)) / 2, left = Math.max(sides[0], Math.min(a - more, sides[1] - need));
    sides[1] = Math.min(sides[1], Math.max(b + more, left + need)); sides[0] = left;
  }
  /**
   * A place ahead of you for one more: in the picture, clear of your thumbs and
   * of everything solid, not behind another sign and not so close to one that
   * you would take both. What cannot be had is given up from the back of that
   * list, so there always is a place.
   *
   * `slot` is which of `of` strips of the picture it should be in. When they all
   * go down at once every one gets its own, and then none can hide another.
   */
  function spot(out, lead, slot = -1, of = 1) {
    const p = state.player.pos, v = state.player.vel;
    picture(Math.max(4, of));
    let best = -1;
    for (let i = 0; i < 120; i++) {
      const w = (sides[1] - sides[0]) / of, loose = i > 80, near = i > 40 ? 0.25 : 0.45;
      const side = slot < 0 || loose ? sides[0] + (sides[1] - sides[0]) * rnd() : sides[0] + w * (slot + near + (1 - 2 * near) * rnd());
      // Neighbours are not the same distance away, so there is a way between any two of them.
      const dz = (slot < 0 || i > 40 ? 8.5 + rnd() * 7 : (slot % 2 ? 8.5 : 11) + rnd() * 2.5) + lead;
      const cx = p.x + Math.max(-2, Math.min(2, v.x * 0.3)), x = cx + side * (dz + CONFIG.camera.distance), z = p.z - dz;
      if (!spotClear(ctx.world, x, z, 1.15)) continue;
      let apart = 9, by = 99;
      for (const o of lying) {
        const s2 = (o.x - cx) / Math.max(4, camZ() - o.z);
        apart = Math.min(apart, Math.abs(s2 - side)); by = Math.min(by, Math.hypot(o.x - x, o.z - z));
      }
      // Those still to come have their strips too.
      for (let k = slot + 1; slot >= 0 && k < of; k++) apart = Math.min(apart, Math.abs(sides[0] + w * (k + 0.5) - side));
      let score = 1 + Math.min(1, by / 4.2) * 5 + Math.min(1, apart / (slot < 0 ? 0.19 : Math.min(room, w * 0.85))) * 4;
      if (inSight(x, z)) score += 3;
      const off = Math.abs(x - laneX(z)) - (lane.w - 1); if (off > 0) score -= Math.min(2, off * 0.3);
      if (score > best) { best = score; out.x = x; out.z = z; }
      if (score >= 12.99) break;
    }
    if (best < 0) { out.x = p.x + (rnd() - 0.4) * 8; out.z = p.z - 11 - lead; }
    return best;
  }
  const _at = { x: 0, z: 0 };
  function lay(text, wait = 0, from = null, lead = 0, slot = -1, of = 1) {
    spot(_at, lead, slot, of);
    const o = { text, x: _at.x, z: _at.z, key: signs.put(text, _at.x, _at.z, wait, from), age: 0, lost: 0 };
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
  function layAll(f = view.q.field) {
    room = f.some((s) => s.length === 2) ? 0.21 : 0.185;
    // Two or three stay near the middle, seven take the whole picture.
    const n = Math.max(4, f.length), a = Math.floor((n - f.length) / 2), there = lying.map((o) => o.text);
    f.forEach((s, i) => { const k = there.indexOf(s); if (k < 0) lay(s, i * 0.09, null, lead(), a + i, n); else there.splice(k, 1); });
    nudge();
  }
  /**
   * After one that was not wanted. All of them go under for a breath, so that there is
   * nothing to look at but the card, and come up again in front of you, in another
   * order. What was beside you would be under your thumb by now; and whoever just runs
   * along the row finds that there is no row. The one in the hand hops out on to its
   * new place first.
   */
  function shuffle(o, q) {
    for (const l of lying) signs.sink(l.key);
    lying = []; later = [];
    const stone = signs.all.find((x) => x.key === o.key), on = () => view.q === q && !q.done && stage === 'play';
    let f = null;
    later.push({ t: 0.2, run: () => {
      if (!on()) return;
      f = core.row(q.field);
      const g = state.player.grabPoint, n = Math.max(4, f.length), i = f.indexOf(o.text);
      if (i >= 0) lay(o.text, 0, { x: g.x, y: g.y, z: g.z, tone: stone && stone.tone }, lead() + Math.max(0, -state.player.vel.z) * (BREATH - 0.2), Math.floor((n - f.length) / 2) + i, n);
    } });
    later.push({ t: BREATH, run: () => { if (on()) layAll(f || q.field); } });
  }
  function pull(o) { lying.splice(lying.indexOf(o), 1); }

  /* ---------------------------------------------------------------- a sign */
  function taken(o) {
    known = true;
    const q = view.q, p = state.player.pos, a = core.take(o.text);
    signs.give(o.key); pull(o);
    if (a.ok) {
      // The ordinary sound and the ordinary snap of the fingers.
      const s = signs.all.find((x) => x.key === o.key);
      bus.emit('collect', { position: s ? s.from.clone() : p.clone(), color: 0xffffff, score: 0, kind: 'emeem', points: 1, perch: false, learn: true });
      had = 0;
      if (a.done) pushBack(7, DAZED); else pushBack(3.5, 1.2);
      view.say = ''; view.peek = 0;
    } else {
      // Out of the hand again and off over the grass.
      ctx.audio.jump({});
      shuffle(o, q);
      view.say = a.say; view.sayT = 2.2; view.good = false;
      if (q.what === 'mem') view.peek = 1.6;
    }
    if (a.ok) for (const s of a.add) lay(s, 0.1, null, lead());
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
    for (let i = later.length - 1; i >= 0; i--) { later[i].t -= dt; if (later[i].t <= 0) { const f = later[i]; later.splice(i, 1); f.run(); } }
    if (hop > 0) {
      // Three quick twists and a little jump ahead.
      if (hop === 0.55) { p.vel.y = Math.max(p.vel.y, 5.2); p.vel.z -= 4; p.grounded = false; }
      hop = Math.max(0, hop - dt);
      p.yaw += Math.sin(hop * 34) * 0.16;
    }

    if (stage === 'round' || stage === 'next') { free(); core.most = Math.floor((sides[1] - sides[0]) / 0.16); }
    if (stage === 'round') {
      const R = core.nextRound(); void R;
      view.q = core.ask(); view.cheer = null; lying = [];
      go(view.q.what === 'mem' ? 'look' : 'ready');
    } else if (stage === 'next') {
      const q = core.ask();
      if (q) { view.q = q; go(q.what === 'mem' ? 'look' : 'ready'); } else {
        view.cheer = core.endRound(); view.brave = core.data.brave; here++;
        ctx.audio.levelup({});
        pushBack(9, TIMES.cheer + 1.5);
        signs.shower(p.pos, p.vel);
        go('cheer');
      }
    } else if (stage === 'look') { if (t >= LOOK_TIME) go('ready'); }
    else if (stage === 'ready') { if (t >= TIMES.ready && (view.ready || t > 5)) { lying = []; layAll(); go('play'); } }
    else if (stage === 'play') roam(dt);
    else if (stage === 'done') { if (t >= TIMES.next) go('next'); }
    else if (stage === 'cheer') { if (t >= TIMES.cheer) { if (core.breakDue()) veil(toBed); else if (here >= ROUNDS_HERE || (view.place !== 'forest' && p.pos.z < state.spawn.z - 34)) veil(moveOn); else go('round'); } }
    else if (stage === 'veil') {
      view.veil = Math.min(1, t / TIMES.veil);
      if (view.veil >= 1) { const f = after; after = null; f(); }
    } else if (stage === 'sleep') sleeping();
    // Coming up from behind the veil, whatever is going on by then.
    if (stage !== 'veil' && view.veil > 0) view.veil = Math.max(0, view.veil - dt / TIMES.lift);

    s.update(dt, p.grabPoint);
  }
  function veil(f) { after = f; for (const l of lying) signs.sink(l.key); lying = []; later = []; go('veil'); }
  function moveOn() { place = (place + 1) % 3; if (place === 0) state.env.time = state.env.time === 'day' ? 'dusk' : 'day'; goTo(pickPlace(place)); startRun(); view.veil = 1; }
  function shiftOver() { goTo(pickPlace(place)); startRun(); view.veil = 1; }

  function roam(dt) {
    const p = state.player.pos, v = state.player.vel;
    let near = null, dist = 1e9;
    // Out of the picture, or beside you and under one of your thumbs.
    const edge = Math.min(1.15, 0.92 / ctx.camera.projectionMatrix.elements[0]);
    for (let i = lying.length - 1; i >= 0; i--) {
      const o = lying[i], dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
      o.age += dt;
      if (d < dist) { dist = d; near = o; }
      // Behind you, or out of the picture for a while: it comes up again in front.
      const off = camZ() - o.z, side = (o.x - p.x) / Math.max(1, off);
      o.lost = Math.abs(side) > edge || dz < -26 || (off < 10.5 && (side < -0.72 || side > 0.95)) ? o.lost + dt : 0;
      if (dz > 1.4 || o.lost > 0.9) { signs.sink(o.key); pull(o); later.push({ t: 0.15, run: again(o.text, view.q) }); }
    }
    // What the claw opens for: see player.js.
    const s = state.player;
    s.hasNearestEmeem = !!near; s.nearestEmeemDist = near ? Math.max(0, dist - 0.6) : Infinity;
    if (near) { s.nearestEmeem.set(near.x, 0.7, near.z); if (dist < TAKE && near.age > 0.45) taken(near); }
    // Run right out of the place: another one, with the same question.
    if (stage === 'play' && !dry(p.z)) veil(shiftOver);
    // Somebody who has never yet taken one, and stands there: nobody has told them what the stones are for.
    if (!known && !core.data.rounds && !view.say) {
      idle = state.input.x || state.input.z ? 0 : idle + dt;
      if (idle > 5) { idle = 0; view.say = 'Run to one!'; view.sayT = 2.6; view.good = true; told(); }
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
    get on() { return on; }, get stage() { return stage; }, get lying() { return lying; }, get signs() { return signs; }, get cap() { return cap; },
    /** For the suites: what would be right now, by name. */
    fits: () => (view.q ? core.fits(view.q) : []),
    placeName: () => BIOME_NAMES[biomeAt(state.player.pos.x, state.player.pos.z)],
    KINDS,
  };
  const ui = createLearnUI(uiRoot, ctx, api);
  return api;
}
