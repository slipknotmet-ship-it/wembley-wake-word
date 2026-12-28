/**
 * The campaign, checked in plain node - no browser, no GPU, no game.
 *
 *   node tools/campaign-node.mjs
 *
 * Four things, in the order they would hurt:
 *   1. every rule does what its sentence says;
 *   2. every level can be STARTED (right biome, dry, not in the falls) and
 *      FINISHED, by arithmetic against the numbers in config.js;
 *   3. stars, unlocks and the shape of the difficulty;
 *   4. saves: round trip, migration, and every kind of rubbish.
 */
import { CONFIG } from '../src/core/config.js';
import { createBus } from '../src/core/bus.js';
import {
  CHAPTERS, LEVELS, LOOKS, ENDLESS_MISSIONS, RULES, MAX_STARS, makeObjective, feedObjective, tickObjective,
  judge, starCount, totalStars, chapterOpen, levelOpen, nextLevel, levelById, spotClear, findSpot, createCampaign,
} from '../src/core/campaign.js';
import { createSave, clean, SAVE_KEY, BAD_KEY, OLD_BEST_KEY, SAVE_VERSION } from '../src/core/save.js';
import {
  biomeAt, BIOME_NAMES, waterAt, waterNear, inFallsVoid, fallsLipZ, boatSpot, lakeCentreZ, lakeIndex,
  LAKE_HALF_Z, LAKE_HALF_X, lakeCentreX, SHORE_WARP_MAX,
} from '../src/world/biome.js';

const fails = [];
let count = 0;
const ok = (label, cond, detail = '') => {
  count++;
  if (!cond) { fails.push(label + (detail ? ': ' + detail : '')); console.log(`  FAIL  ${label}${detail ? ' -- ' + detail : ''}`); }
  else if (process.argv.includes('-v')) console.log(`  PASS  ${label}${detail ? ' -- ' + detail : ''}`);
};
const section = (s) => console.log(`\n== ${s} ==`);

/* ================================================================== 1. rules */
section('every rule type');

const blankView = () => ({ time: 0, score: 0, ahead: 0, dist: 30, swim: 0, perched: false, across: false, noPickups: false });
/** Plays a script of [event, payload, viewPatch] or [viewPatch] at one objective. */
function play(spec, script) {
  const o = makeObjective(spec);
  const v = blankView();
  for (const s of script) {
    if (typeof s[0] === 'string') { Object.assign(v, s[2] || {}); feedObjective(o, s[0], s[1], v); }
    else { Object.assign(v, s[0]); tickObjective(o, v); }
  }
  return o;
}
const E1 = ['collect', { kind: 'emeem', points: 1 }];
const RUN = ['collect', { kind: 'runner', points: 3 }];
const BAD = ['collect', { kind: 'amaam', points: -2 }];
const GOLD = ['collect', { kind: 'golden', points: 0 }];
const is = (label, o, want) => ok(label, Object.keys(want).every((k) => o[k] === want[k]),
  JSON.stringify(Object.fromEntries(Object.keys(want).map((k) => [k, o[k]]))));

is('collect counts emeems and runners', play({ type: 'collect', n: 2 }, [E1, RUN]), { value: 2, done: true });
is('collect ignores amaams and goldens', play({ type: 'collect', n: 1 }, [BAD, GOLD]), { value: 0, done: false });
is('golden counts only goldens', play({ type: 'golden', n: 2 }, [E1, GOLD, RUN, GOLD]), { value: 2, done: true });
is('score follows the score', play({ type: 'score', n: 20 }, [[{ score: 19 }]]), { value: 19, done: false });
is('score latches: losing points later cannot undo it', play({ type: 'score', n: 20 }, [[{ score: 20 }], [{ score: 12 }]]), { done: true, value: 20 });
is('survive needs the full time', play({ type: 'survive', n: 45 }, [[{ time: 44.9 }]]), { done: false });
is('survive is met on the second', play({ type: 'survive', n: 45 }, [[{ time: 45 }]]), { done: true });
is('travel keeps the furthest point', play({ type: 'travel', n: 100 }, [[{ ahead: 80 }], [{ ahead: 20 }]]), { value: 80, done: false });
is('travel completes', play({ type: 'travel', n: 100 }, [[{ ahead: 101 }]]), { value: 100, done: true });
is('rock counts perched ones only', play({ type: 'rock', n: 2 }, [E1, [...E1, { perched: true }]]), { value: 1, done: false });
is('rock ignores a perched amaam', play({ type: 'rock', n: 1 }, [[...BAD, { perched: true }]]), { value: 0 });
is('exit wants the gate and nothing else', play({ type: 'exit', limit: 50 }, [['questtaken', { kind: 'lantern' }]]), { done: false });
is('exit is met at the gate', play({ type: 'exit', limit: 50 }, [['questtaken', { kind: 'gate' }]]), { done: true, limit: 50 });
is('boat: getting off on the near side is not a crossing', play({ type: 'boat' }, [['unboard', { swamped: false }]]), { done: false });
is('boat: sinking is not a crossing', play({ type: 'boat' }, [['unboard', { swamped: true }, { across: true }]]), { done: false });
is('boat: beaching on the far side is', play({ type: 'boat' }, [['unboard', { swamped: false }, { across: true }]]), { done: true });
is('boat: hopping out in the shallows and wading ashore is', play({ type: 'boat' }, [['unboard', { swamped: false }, { past: true, swim: 0.7 }], [{ across: true, swim: 0.2 }]]), { done: true });
is('boat: hopping out in the middle and swimming is not', play({ type: 'boat' }, [['unboard', { swamped: false }, { past: true, swim: 1 }], [{ across: true, swim: 0 }]]), { done: false });
is('boat: nor is sinking in the shallows', play({ type: 'boat' }, [['unboard', { swamped: true }, { past: true, swim: 0.5 }], [{ across: true, swim: 0 }]]), { done: false });
is('falls', play({ type: 'falls' }, [['falls', {}]]), { done: true });
is('lantern counts lanterns', play({ type: 'lantern', n: 2 }, [['questtaken', { kind: 'lantern' }], ['questtaken', { kind: 'gate' }]]), { value: 1, done: false });
is('key: the gate does not open without it', play({ type: 'key' }, [['questtaken', { kind: 'gate' }]]), { value: 0 });
is('key: key, then gate', play({ type: 'key' }, [['questtaken', { kind: 'key' }], ['questtaken', { kind: 'gate' }]]), { value: 2, done: true });
is('powerup counts uses', play({ type: 'powerup', n: 2 }, [['powerup', { kind: 'dash' }], GOLD]), { value: 1, done: false });
is('powerup falls back to goldens in a build without them', play({ type: 'powerup', n: 1 }, [[...GOLD, { noPickups: true }]]), { done: true });
is('nearmiss: close is not enough', play({ type: 'nearmiss', n: 1 }, [[{ dist: 2 }], [{ dist: 4 }]]), { value: 0 });
is('nearmiss: close, then clear', play({ type: 'nearmiss', n: 1 }, [[{ dist: 2 }], [{ dist: 7 }]]), { done: true });
is('nearmiss: hovering at the line is one, not many', play({ type: 'nearmiss', n: 5 }, [[{ dist: 2.9 }], [{ dist: 3.1 }], [{ dist: 2.9 }], [{ dist: 7 }], [{ dist: 8 }]]), { value: 1 });
is('noamaam breaks on an amaam', play({ type: 'noamaam' }, [E1, BAD]), { failed: true, done: false });
is('noamaam holds otherwise', play({ type: 'noamaam' }, [E1, GOLD]), { failed: false, done: false });
is('noswim allows wading out to a canoe', play({ type: 'noswim' }, [[{ swim: 0.3 }]]), { failed: false });
is('noswim breaks in deep water', play({ type: 'noswim' }, [[{ swim: 0.8 }]]), { failed: true });
is('nojump', play({ type: 'nojump' }, [['jump', {}]]), { failed: true });
is('under breaks past the time', play({ type: 'under', n: 60 }, [[{ time: 60.1 }]]), { failed: true });
is('under holds up to it', play({ type: 'under', n: 60 }, [[{ time: 60 }]]), { failed: false });
is('far breaks inside the line', play({ type: 'far', n: 4 }, [[{ dist: 3.9 }]]), { failed: true });
is('far holds outside it', play({ type: 'far', n: 4 }, [[{ dist: 4.1 }]]), { failed: false });

{
  const mk = () => [makeObjective({ type: 'collect', n: 1 }), makeObjective({ type: 'noamaam' }), makeObjective({ type: 'golden', n: 1 })];
  let s = mk(); feedObjective(s[0], ...E1, blankView());
  ok('judge: a "never" that held counts, an unmet count does not', judge(s) === 0b011, String(judge(s)));
  s = mk(); for (const o of s) for (const e of [BAD, GOLD, E1]) feedObjective(o, ...e, blankView());
  ok('judge: a broken "never" does not', judge(s) === 0b101, String(judge(s)));
}
for (const t of Object.keys(RULES)) {
  const o = makeObjective({ type: t, n: 3, limit: 30 });
  ok(`${t} has words`, o.text.length > 5 && !/undefined|NaN/.test(o.text), o.text);
}

/* ================================================================= 2. levels */
section('thirty levels, startable');

ok('thirty of them', LEVELS.length === 30 && CHAPTERS.length === 5);
ok('unique ids', new Set(LEVELS.map((l) => l.id)).size === 30);
ok('unique names', new Set(LEVELS.map((l) => l.name)).size === 30);
const scratch = { a: 0, b: 0, w: 0 };
const TIMES = ['day', 'dusk', 'night'];
const SKIES = ['clear', 'rain', 'snow', 'fog'];
for (const l of LEVELS) {
  const { x, z } = l.spawn;
  const b = biomeAt(x, z, scratch);
  ok(`${l.id} spawns in its biome`, b === l.biome, `${BIOME_NAMES[b]}, wanted ${BIOME_NAMES[l.biome]}`);
  ok(`${l.id} spawns dry`, waterAt(x, z) === 0 && [0, 1, 2, 3, 4, 5, 6, 7].every((i) => waterAt(x + Math.cos(i * 0.785) * 7, z + Math.sin(i * 0.785) * 7) === 0));
  ok(`${l.id} spawns clear of the falls`, !inFallsVoid(x, z, 7) && !(z < fallsLipZ(x) && z > fallsLipZ(x) - 30));
  ok(`${l.id} sky`, TIMES.includes(l.env.time) && SKIES.includes(l.env.weather));
  ok(`${l.id} has two bonuses and words`, l.bonus.length === 2 && l.hook.length > 10 && l.tip.length > 10);
  ok(`${l.id} text is short enough for a phone`, l.name.length <= 22 && l.hook.length <= 74 && l.tip.length <= 74, `${l.name.length}/${l.hook.length}/${l.tip.length}`);
  ok(`${l.id} fits its threat to the ladder`, l.threat.start <= l.threat.cap && l.threat.cap <= 6 && l.threat.speed > 0.71);
  // A hazard belongs to a biome; one listed for the wrong one just never appears.
  const HOME = { thorns: [0, 1], mud: [0, 3], quicksand: [2], rocks: [1], vents: [3] };
  ok(`${l.id} hazards belong there`, l.danger.every((d) => HOME[d] && (l.main.type === 'travel' || HOME[d].includes(l.biome))), l.danger.join(' '));
  ok(`${l.id} hazard tip fits`, l.dangerTip.length <= 74);
  if (l.lake >= 0) {
    ok(`${l.id} has a lake in front of it`, z > lakeCentreZ(l.lake) + LAKE_HALF_Z - SHORE_WARP_MAX && z - lakeCentreZ(l.lake) < 80);
    ok(`${l.id} cannot be walked round by accident`, Math.abs(x - lakeCentreX(l.lake)) < LAKE_HALF_X - 40);
  } else {
    // Nobody should run into a lake a level never mentioned: check the ground
    // its own objective takes you over.
    const far = l.main.type === 'travel' ? l.main.n
      : l.quest ? l.quest.reduce((n, q) => n + q[q.length - 1][0], 0) : 0;
    let wet = false;
    for (let d = 0; d <= far; d += 2) if (waterNear(x, z - d, 4)) wet = true;
    ok(`${l.id} has a dry way forward`, !wet);
  }
}

section('quest items land somewhere you can stand');
/** A world of biome water and falls plus a deterministic scatter of trunks, at
 *  about the density the real one has. */
const fakeWorld = {
  queryAABB(lo, hi, out) {
    out.length = 0;
    for (let i = Math.floor(lo.x / 7) - 1; i <= Math.floor(hi.x / 7) + 1; i++) {
      for (let j = Math.floor(lo.z / 7) - 1; j <= Math.floor(hi.z / 7) + 1; j++) {
        const h = Math.abs(Math.sin(i * 127.1 + j * 311.7) * 43758.5453) % 1;
        if (h > 0.55) continue;
        const cx = i * 7 + h * 6, cz = j * 7 + ((h * 91) % 1) * 6, r = 0.4 + h * 2;
        if (cx + r < lo.x || cx - r > hi.x || cz + r < lo.z || cz - r > hi.z) continue;
        out.push({ min: { x: cx - r, y: 0, z: cz - r }, max: { x: cx + r, y: 3, z: cz + r } });
      }
    }
    return out;
  },
};
const R = { lantern: 1.3, key: 1.3, gate: 3.2 };
for (const l of LEVELS) {
  if (!l.quest) continue;
  const kinds = l.quest.map((q) => q[0]).join('>');
  ok(`${l.id} asks for what it lays out`,
    (l.main.type === 'lantern' && kinds === 'lantern' && l.quest[0].length - 1 === l.main.n)
    || (l.main.type === 'key' && kinds === 'key>gate') || (l.main.type === 'exit' && kinds === 'gate'), `${l.main.type}: ${kinds}`);
  let ax = l.spawn.x, az = l.spawn.z;
  for (const q of l.quest) {
    let last = null;
    for (let i = 1; i < q.length; i++) {
      const x = ax + q[i][1], z = az - q[i][0];
      ok(`${l.id} ${q[0]} ${i} is ahead`, q[i][0] >= 20, `${q[i][0]} m`);
      const s = { x: 0, z: 0 };
      const found = findSpot(fakeWorld, x, z, R[q[0]], s);
      ok(`${l.id} ${q[0]} ${i} has a clear spot nearby`, found && spotClear(fakeWorld, s.x, s.z, R[q[0]]) && Math.hypot(s.x - x, s.z - z) < 16,
        `moved ${Math.hypot(s.x - x, s.z - z).toFixed(1)} m`);
      ok(`${l.id} ${q[0]} ${i} is dry`, waterAt(x, z) === 0 && !inFallsVoid(x, z, 3));
      last = { x, z };
    }
    ax = last.x; az = last.z;
  }
}

section('and finishable, by the numbers in config.js');
/**
 * THE PACE MODEL. Deliberately a mediocre player.
 *
 *   ground   80% of walking speed: nobody runs a straight line through a wood.
 *   prize    seconds per emeem. The field holds perChunk per 32 m square, so the
 *            nearest one is 1/(2*sqrt(density)) away on average; at the speed of
 *            a hand slowed by its own reach, and doubled because you also have
 *            to look for it and go round things. Comes out near 1.6 s.
 *   the rest are the same sum with that kind's share of the field, and rock tops
 *   by how many climbable rocks a biome's mix puts in a chunk.
 */
const P = CONFIG.player, W = CONFIG.world, M = CONFIG.monster;
const ground = P.walkSpeed * 0.8;
const reachSpeed = P.walkSpeed * (1 - P.reachSlowdown);
const kinds = CONFIG.emeem.kinds;
const weight = Object.values(kinds).reduce((n, k) => n + k.weight, 0);
const density = CONFIG.emeem.perChunk / (W.chunkSize * W.chunkSize);
const nearest = (d) => 1 / (2 * Math.sqrt(d));
const perPrize = 2 * nearest(density * (kinds.emeem.weight + kinds.runner.weight) / weight) / reachSpeed;
const perGolden = 2 * nearest(density * kinds.golden.weight / weight) / ground;
const perRock = (biome) => {
  const b = W.biomes[biome];
  const mix = Object.values(b.mix).reduce((n, v) => n + v, 0);
  const tops = W.obstaclesPerChunkBase * (b.mix.rock / mix) * (b.rock.slab + b.rock.block);
  return 2 * nearest(tops / (W.chunkSize * W.chunkSize)) / ground + 1;
};
/** Metres a second he really covers at a tier: his speed, less what he loses to
 *  the scenery. A pine or a slab stops him and a dune does not, so sand is
 *  worth far less to you than a wood, and the shore's levels start lower. */
const eff = (tier, k = 1, biome = 0) => {
  // How often the world brakes him, per tier: tools/scrape.mjs measured 4.9% at
  // the bottom and 49.5% at the top, in the wood, and it climbs evenly between.
  const solid = (b) => { const m = W.biomes[b].mix; return m.tree + m.rock + m.fallen + m.pylon; };
  const p = (0.049 + (0.495 - 0.049) * (tier / 7)) * Math.min(1.2, solid(biome) / solid(0));
  return CONFIG.levels[tier].speed * k * (1 - (1 - M.obstacleSlowdown) * p);
};
const perPoint = perPrize / ((kinds.emeem.weight * 1 + kinds.runner.weight * 3) / (kinds.emeem.weight + kinds.runner.weight));
const B = W.boat;
const crossing = (2 * (LAKE_HALF_Z + SHORE_WARP_MAX)) / B.speed + B.speed / (2 * B.accel);

function seconds(m, l) {
  const walk = () => {
    let d = 0, x = 0, z = 0;
    for (const q of l.quest) {
      let ox = x, oz = z, lx = 0, lz = 0;
      for (let i = 1; i < q.length; i++) {
        lx = ox + q[i][1]; lz = oz + q[i][0];
        d += Math.hypot(lx - x, lz - z); x = lx; z = lz;
      }
    }
    return d;
  };
  const toBoat = () => {
    let best = Infinity; const s = {};
    for (let i = 0; i < 3; i++) { boatSpot(l.lake, i, s); best = Math.min(best, Math.hypot(s.x - l.spawn.x, s.z - l.spawn.z)); }
    return best / ground;
  };
  switch (m.type) {
    case 'collect': return m.n * perPrize;
    case 'golden': return m.n * perGolden;
    case 'score': return m.n * perPoint;
    case 'survive': return m.n;
    case 'travel': return m.n / ground;
    case 'rock': return m.n * perRock(l.biome);
    case 'boat': case 'falls': return toBoat() + crossing;
    case 'exit': case 'key': {
      const over = l.lake >= 0 ? toBoat() + crossing - (2 * LAKE_HALF_Z) / ground : 0;
      return walk() / ground + over;
    }
    case 'lantern': return walk() / ground;
    case 'powerup': return m.n * 20;
    case 'nearmiss': return m.n * 12;
    default: return 0;
  }
}
console.log(`  a prize ${perPrize.toFixed(1)} s, a golden ${perGolden.toFixed(1)} s, a rock top ${[0, 1, 2, 3].map((b) => perRock(b).toFixed(1)).join('/')} s, a crossing ${crossing.toFixed(1)} s of ${(1 / B.drain).toFixed(1)}`);
ok('one hull is enough for one crossing', crossing < (1 / B.drain) * 0.85, `${crossing.toFixed(1)} s of ${(1 / B.drain).toFixed(1)}`);

const COUNTS = ['collect', 'golden', 'score', 'rock', 'powerup', 'nearmiss'];
for (const l of LEVELS) {
  const need = seconds(l.main, l);
  const extra = l.bonus.filter((b) => COUNTS.includes(b.type)).reduce((n, b) => n + seconds(b, l), 0);
  // Collecting is free where the main objective is collecting too: the same
  // emeems count twice. So a level takes whichever is longer, not the sum -
  // except across country, where stopping for one is time not spent running.
  const all = ['collect', 'rock', 'score', 'survive'].includes(l.main.type) ? Math.max(need, extra) : need + extra * 0.6;
  if (process.argv.includes('-v')) console.log(`    ${l.id.padEnd(8)} main ${need.toFixed(0)} s, all ${all.toFixed(0)} s`);
  if (l.main.limit) ok(`${l.id} fits its clock`, need < l.main.limit * 0.85 && all < l.main.limit, `${need.toFixed(0)} s, all three ${all.toFixed(0)} s, of ${l.main.limit}`);
  for (const b of l.bonus) {
    if (b.type === 'under') ok(`${l.id} fits its speed bonus`, need < b.n * 0.85 && all < b.n, `${need.toFixed(0)} s, all ${all.toFixed(0)} s, of ${b.n}`);
    // A count that can only be finished BEFORE the main objective ends the level.
    if (l.main.type === 'collect' && ['collect', 'rock'].includes(b.type)) ok(`${l.id}'s bonus fits inside its main`, b.n <= l.main.n);
    if (l.main.type === 'survive') ok(`${l.id}'s ${b.type} fits in the time`, seconds(b, l) < l.main.n * 0.8, `${seconds(b, l).toFixed(0)} s of ${l.main.n}`);
  }
  ok(`${l.id} is under three minutes`, all < 180, `${all.toFixed(0)} s`);
  // THE FAIRNESS LINE. At every tier a level can reach, he covers less ground
  // through props than you do. Not by much, at the end - but never the reverse.
  const worstOf = eff(l.threat.cap, l.threat.speed, l.biome);
  ok(`${l.id} can be outrun at its worst`, worstOf < P.walkSpeed, `${worstOf.toFixed(2)} against ${P.walkSpeed}`);
  if (l.main.type === 'nearmiss' || l.bonus.some((b) => b.type === 'nearmiss')) {
    ok(`${l.id} lets you get away again`, eff(l.threat.cap, l.threat.speed, l.biome) < P.walkSpeed * 0.95);
  }
}

section('no level asks for two things that cannot both be done');
const CLASH = [['rock', 'nojump'], ['nearmiss', 'far'], ['boat', 'far']];
for (const l of LEVELS) {
  const t = [l.main, ...l.bonus].map((m) => m.type);
  ok(`${l.id} has three different missions`, new Set(t).size === 3, t.join(' '));
  for (const [a, b] of CLASH) ok(`${l.id} is not ${a} and ${b}`, !(t.includes(a) && t.includes(b)));
  const wet = t.some((x) => ['boat', 'falls', 'noswim'].includes(x));
  ok(`${l.id} only mentions water where there is some`, !wet || l.lake >= 0 || t.every((x) => x !== 'boat' && x !== 'falls'));
  if (t.includes('falls')) ok(`${l.id} is on the lake with the waterfall`, l.lake === 0 && lakeIndex(l.spawn.z) === 0);
}

section('the shape of the difficulty');
const WANT = ['collect', 'golden', 'score', 'survive', 'travel', 'rock', 'exit', 'boat', 'falls', 'lantern', 'key', 'powerup', 'noamaam', 'noswim', 'nojump', 'under', 'far', 'nearmiss'];
const used = new Set(LEVELS.flatMap((l) => [l.main, ...l.bonus].map((m) => m.type)));
ok('every objective type is used somewhere', WANT.every((t) => used.has(t)), WANT.filter((t) => !used.has(t)).join(' '));
// Pressure is the fastest he gets in a level, in metres a second through props.
const pressure = LEVELS.map((l) => (eff(l.threat.start, l.threat.speed, l.biome) + eff(l.threat.cap, l.threat.speed, l.biome)) / 2);
const mean = (ci) => LEVELS.reduce((n, l, i) => n + (l.chapter === ci ? pressure[i] : 0), 0) / 6;
ok('each chapter presses harder than the last', [1, 2, 3, 4].every((c) => mean(c) > mean(c - 1)), [0, 1, 2, 3, 4].map((c) => mean(c).toFixed(2)).join(' '));
let worst = 0, at = '';
for (let i = 1; i < 30; i++) if (pressure[i] - pressure[i - 1] > worst) { worst = pressure[i] - pressure[i - 1]; at = LEVELS[i].id; }
ok('and no single step is a cliff', worst < 0.75, `${worst.toFixed(2)} m/s at ${at}`);
// One new idea at a time, once the first level has introduced the basics. A
// hazard is an idea too, and the level that brings one in has to say so.
const met = new Set();
let busiest = 0;
for (const l of LEVELS) {
  const fresh = [...[l.main, ...l.bonus].map((m) => m.type), ...l.danger].filter((t) => !met.has(t));
  if (l.main.type !== 'travel') for (const d of l.danger) if (!met.has(d)) ok(`${l.id} explains ${d}`, l.dangerTip.length > 10);
  fresh.forEach((t) => met.add(t));
  if (l.n > 1) busiest = Math.max(busiest, fresh.length);
  if (l.n > 1 && fresh.length > 1) ok(`${l.id} introduces one thing`, false, fresh.join(' '));
}
ok('no level after the first introduces two things', busiest <= 1);
for (let c = 0; c < 5; c++) {
  const f = LEVELS[c * 6 + 5];
  ok(`${CHAPTERS[c].name} ends on something bigger than counting`, ['lantern', 'exit', 'falls', 'key'].includes(f.main.type), f.main.type);
}

/* ================================================================= 3. unlocks */
section('stars and unlocks');
const S = (o) => o;
ok('mask to stars', [0, 1, 2, 3, 4, 5, 6, 7].map(starCount).join('') === '01121223');
ok('nothing earned: only the first level is open', LEVELS.filter((l) => levelOpen(l.id, {})).map((l) => l.id).join() === 'pines-1');
ok('one star opens the next', levelOpen('pines-2', S({ 'pines-1': 1 })) && !levelOpen('pines-3', S({ 'pines-1': 7 })));
const allMains = {}; for (const l of LEVELS.slice(0, 6)) allMains[l.id] = 1;
ok('six bare finishes do not open chapter two', !chapterOpen(1, allMains), `${totalStars(allMains)} of ${CHAPTERS[1].need}`);
ok('PLAY then goes back for a bonus, not nowhere', nextLevel(allMains).id === 'pines-1');
ok('two bonuses do', chapterOpen(1, { ...allMains, 'pines-1': 7 }));
ok('and PLAY moves on', nextLevel({ ...allMains, 'pines-1': 7 }).id === 'peaks-1');
ok('PLAY starts at the beginning', nextLevel({}).id === 'pines-1');
const everything = {}; for (const l of LEVELS) everything[l.id] = 7;
ok('ninety stars, and then nothing left to play', totalStars(everything) === 90 && MAX_STARS === 90 && nextLevel(everything) === null);
for (let c = 1; c < 5; c++) {
  const before = c * 18;
  ok(`${CHAPTERS[c].name} asks for no more than two thirds`, CHAPTERS[c].need > CHAPTERS[c - 1].need && CHAPTERS[c].need <= before * 0.67, `${CHAPTERS[c].need} of ${before}`);
}
ok('five looks, the first free, the last short of perfect', LOOKS.length === 5 && LOOKS[0].need === 0
  && LOOKS.every((k, i) => i === 0 || k.need > LOOKS[i - 1].need) && LOOKS[4].need < 90);
ok('levels by number and by id', levelById(7).id === 'peaks-1' && levelById('peaks-1').n === 7 && levelById('x') === null && levelById('__proto__') === null);

/* =================================================================== 4. saves */
section('saves');
const store = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};
{
  const st = store();
  const a = createSave(st);
  a.data.stars['pines-1'] = 5; a.data.bank = 40; a.data.look = 'tanned'; a.setBest(31);
  const b = createSave(st);
  ok('round trip', b.data.stars['pines-1'] === 5 && b.data.bank === 40 && b.data.look === 'tanned' && b.data.best === 31 && b.data.v === SAVE_VERSION);
  ok('the old key is still written', st.getItem(OLD_BEST_KEY) === '31');
}
ok('migrates a best score from before there were saves', createSave(store({ [OLD_BEST_KEY]: '57' })).data.best === 57);
ok('and keeps the higher of the two', createSave(store({ [OLD_BEST_KEY]: '57', [SAVE_KEY]: '{"v":1,"best":12}' })).data.best === 57);
ok('a save with no version is upgraded', createSave(store({ [SAVE_KEY]: '{"best":9,"stars":{"pines-1":3}}' })).data.stars['pines-1'] === 3);
{
  const st = store({ [SAVE_KEY]: '{"v":1,"best":12,"sta', [OLD_BEST_KEY]: '20' });
  const s = createSave(st);
  ok('half a save: starts fresh, keeps the best, sets the wreck aside', s.data.best === 20 && Object.keys(s.data.stars).length === 0 && st.getItem(BAD_KEY).startsWith('{"v":1'));
}
const rubbish = [null, undefined, 0, 7, 'x', [], [1, 2], true, { v: 'x' }, { v: -3 }, { v: NaN }, { v: 1, best: 'x', bank: -4, stars: [], look: 9, endless: 3 },
  { v: 1, stars: { 'pines-1': 99, 'pines-2': -1, 'pines-3': 1.5, 'pines-4': '7', __proto__: 7, constructor: 3, 'pines-5': 6 } },
  { v: 1, endless: { next: -9, slots: [null, 3, { id: 5 }, { id: 'e01', value: 'x' }] } }, { v: 99, best: 5, stars: { 'pines-1': 7 } }];
for (const r of rubbish) {
  let d = null;
  try { d = clean(r, 'junk'); } catch { /* reported below */ }
  ok(`survives ${JSON.stringify(r)}`, d && d.v === SAVE_VERSION && Number.isFinite(d.best) && d.bank >= 0
    && Object.values(d.stars).every((m) => m > 0 && m < 8) && Array.isArray(d.endless.slots));
}
ok('keeps the good star beside the bad ones', JSON.stringify(clean(rubbish[12]).stars) === '{"pines-5":6}', JSON.stringify(clean(rubbish[12]).stars));
ok('reads a later version as far as it can', clean(rubbish[14]).stars['pines-1'] === 7);
const angry = { getItem() { throw new Error('no'); }, setItem() { throw new Error('full'); } };
ok('storage that throws', createSave(angry).flush() === false && createSave(null).flush() === false);

/* ============================================================ the live half */
section('the runtime, with everything around it faked');
/** Enough of ctx for createCampaign. startRun is main.js's, in two lines. */
function rig(opts = {}) {
  const bus = createBus();
  const vec = () => ({ x: 0, y: 0, z: 0 });
  const state = {
    phase: 'menu', mode: 'endless', time: 0, score: 0, spawn: { x: 0, z: 0 }, env: { time: 'day', weather: 'clear' },
    threat: { start: 0, cap: 99, speed: 1 }, cosmetic: {}, stats: { emeems: 0 },
    player: { pos: vec(), boat: 0, nearestEmeem: vec(), nearestEmeemDist: Infinity, hasNearestEmeem: false }, monster: { distanceToPlayer: 30 },
  };
  const ctx = { state, bus, world: opts.world || { queryAABB: (a, b, o) => { o.length = 0; return o; } }, pickups: opts.pickups || null, save: createSave(opts.store || store()) };
  const c = createCampaign(ctx);
  const startRun = () => { state.phase = 'playing'; state.time = 0; state.score = 0; state.player.pos.x = state.spawn.x; state.player.pos.z = state.spawn.z; state.monster.distanceToPlayer = 30; c.onRunStart(); };
  bus.on('start', () => { c.leave(); startRun(); });
  bus.on('restart', startRun);
  const log = [];
  for (const e of ['missioncomplete', 'missionprogress', 'missionfailed', 'bank']) bus.on(e, (p) => log.push([e, { ...p }]));
  /** Advances game time in 60 Hz steps, walking at (vx, vz). */
  const run = (s, vx = 0, vz = 0) => { for (let i = 0; i < s * 60 && state.phase === 'playing'; i++) { state.time += 1 / 60; state.player.pos.x += vx / 60; state.player.pos.z += vz / 60; c.update(1 / 60); } };
  const emeem = (o = {}) => { state.score = Math.max(0, state.score + (o.points ?? 1)); bus.emit('collect', { kind: 'emeem', points: 1, ...o }); };
  return { ctx, state, bus, c, log, run, emeem };
}
{
  const g = rig();
  g.c.start('pines-1');
  ok('start() sets the scene', g.state.mode === 'campaign' && g.state.threat.cap === 0 && g.state.phase === 'playing' && g.c.objectives.length === 3);
  for (let i = 0; i < 5; i++) g.emeem();
  g.run(0.1);
  ok('five emeems win level one', g.state.phase === 'won' && g.c.status === 'won' && g.c.result.stars === 3);
  ok('missioncomplete says so', g.log.some(([e, p]) => e === 'missioncomplete' && p.level === 'pines-1' && p.stars === 3));
  ok('missionprogress counted up', g.log.filter(([e, p]) => e === 'missionprogress' && p.index === 0).map(([, p]) => p.value).join() === '1,2,3,4,5');
  g.bus.emit('caught');
  ok('nothing can catch you once you have won', g.c.status === 'won');
  ok('next() moves on', g.c.next() === true && g.c.level.id === 'pines-2');
  g.emeem({ kind: 'amaam', points: -2 });
  g.bus.emit('caught'); g.state.phase = 'dead';
  ok('caught is a failure, and saves nothing', g.c.status === 'failed' && g.c.reason === 'caught' && !g.ctx.save.data.stars['pines-2']);
  g.bus.emit('restart');
  ok('restart is the same level from the top', g.c.level.id === 'pines-2' && g.c.objectives[1].failed === false && g.c.objectives[0].value === 0);
  g.emeem({ kind: 'amaam', points: -2 });
  for (let i = 0; i < 8; i++) g.emeem();
  g.run(0.1);
  ok('two of three', g.c.result.stars === 2 && g.ctx.save.data.stars['pines-2'] === 0b101);
  g.c.start('pines-2'); g.run(76);
  for (let i = 0; i < 8; i++) g.emeem();
  g.run(0.1);
  ok('the missing star on a second visit makes three', g.c.result.stars === 2 && g.ctx.save.data.stars['pines-2'] === 7);
  g.bus.emit('start');
  ok('start goes back to endless exactly', g.state.mode === 'endless' && g.c.level === null && g.state.spawn.x === 0 && g.state.threat.cap === 99 && g.state.env.time === 'day');
}
{
  const g = rig();
  g.state.spawn.x = 5; g.state.spawn.z = -600; g.state.env.time = 'night';
  g.bus.emit('start');
  ok('a tool that sets its own spawn keeps it', g.state.spawn.z === -600 && g.state.env.time === 'night');
}
{
  const g = rig();
  g.c.start('peaks-6'); g.run(56);
  ok('time out', g.c.status === 'failed' && g.c.reason === 'time' && g.state.phase === 'dead' && g.log.some(([e, p]) => e === 'missionfailed' && p.reason === 'time'));
}
// The lake levels end when the lake is behind you, one way or the other: a level
// that can no longer be won and does not say so is a level that is broken.
for (const id of ['shore-2', 'night-3', 'shore-6']) {
  const g = rig();
  const l = g.c.start(id) && g.c.level;
  const far = lakeCentreZ(l.lake) - LAKE_HALF_Z - SHORE_WARP_MAX;
  g.bus.emit('board', {}); g.state.player.boat = 1;
  g.state.player.pos.z = lakeCentreZ(l.lake) - 20; g.run(0.1);
  g.state.player.boat = 0; g.bus.emit('unboard', { swamped: true });
  g.state.player.pos.z = far; g.run(0.1);
  ok(`${id}: still playing at the shore`, g.state.phase === 'playing');
  g.state.player.pos.z = far - 7; g.run(0.1);
  ok(`${id}: sunk, ashore and past it is a loss that says so`, g.state.phase === 'dead' && g.c.reason === 'missed' && g.log.filter(([e]) => e === 'missionfailed').length === 1);
}
{
  // The arrow goes to where a canoe is now, not to where it was moored.
  const boats = [{ x: -28, z: -1395, taken: false }, { x: 24, z: -1396, taken: false }, { x: 80, z: -1398, taken: false }];
  const g = rig();
  g.ctx.boats = { debug: () => ({ boats: boats.map((b) => ({ ...b })) }) };
  g.c.start('shore-2');
  g.run(0.1);
  const first = { x: g.c.target.x, z: g.c.target.z, kind: g.c.target.kind };
  const i = boats.reduce((m, b, k) => (Math.abs(b.x - first.x) < Math.abs(boats[m].x - first.x) ? k : m), 0);
  g.state.player.pos.x = first.x; g.state.player.pos.z = first.z - 14;
  boats[i].x = first.x + 3; boats[i].z = first.z - 15;
  g.bus.emit('unboard', { swamped: false }); g.run(0.05);
  ok('the arrow finds a canoe where you left it', first.kind === 'canoe' && g.c.target.kind === 'canoe' && Math.abs(g.c.target.x - boats[i].x) < 0.01, `${g.c.target.kind} at ${g.c.target.x.toFixed(1)}`);
  boats[i].taken = true; g.bus.emit('unboard', { swamped: true }); g.run(0.05);
  ok('and not a sunk one', g.c.target.kind === 'shore', g.c.target.kind);
}
{
  // An arch is reached by going through it.
  const g = rig();
  g.c.start('peaks-6'); g.state.player.pos.z = g.state.spawn.z - 110; g.run(0.1);
  const t = { x: g.c.target.x, z: g.c.target.z }, p = g.state.player.pos;
  p.x = t.x; p.z = t.z + 1.1; g.run(0.05);
  ok('a metre short of the arch is not through it', g.state.phase === 'playing');
  p.x = t.x + 4; p.z = t.z - 0.5; g.run(0.05);
  ok('nor is going round it', g.state.phase === 'playing');
  p.z = t.z + 0.6; p.x = t.x + 1; g.run(0.05);
  p.z = t.z - 0.6; g.run(0.02);
  ok('through it is, even between two frames', g.state.phase === 'won');
}
{
  // Rock tops, told apart without the event's help, over ground that is not flat.
  const top = { min: { x: -1, y: 0, z: -7 }, max: { x: 1, y: 0.9, z: -5 } };
  const world = {
    sampleGroundY: (x) => (x > 20 ? 1.0 : 0),
    queryAABB: (lo, hi, o) => { o.length = 0; if (lo.x < 1 && hi.x > -1 && lo.z < -5 && hi.z > -7) o.push(top); return o; },
  };
  const g = rig({ world });
  g.c.start('pines-4');
  const pl = g.state.player;
  const see = (x, y, z) => { pl.hasNearestEmeem = true; pl.nearestEmeemDist = 4; Object.assign(pl.nearestEmeem, { x, y, z }); g.run(0.05); };
  Object.assign(pl.pos, { x: 0, y: 0, z: -2 });
  see(0, 1.2, -6); g.emeem({ position: { x: 0, y: 0.6, z: -4.6 } });
  ok('one off a rock counts', g.c.objectives[0].value === 1);
  see(0, 0.72, -14); Object.assign(pl.pos, { x: 0, y: 0, z: -13 }); g.emeem({ position: { x: 0, y: 0.6, z: -13 } });
  ok('one at the top of its bob on the ground does not', g.c.objectives[0].value === 1);
  Object.assign(pl.pos, { x: 24, y: 1, z: -13 }); see(24, 1.5, -17); g.emeem({ position: { x: 24, y: 1.6, z: -14 } });
  ok('nor does one on top of a dune', g.c.objectives[0].value === 1);
}
// Every quest level walked by following the arrow and nothing else, in a world
// with no power-ups part at all.
for (const l of LEVELS.filter((q) => q.quest)) {
  const g = rig({ world: fakeWorld });
  g.c.start(l.id);
  let guard = 0;
  while (g.state.phase === 'playing' && guard++ < 60 * 170) {
    const t = g.c.target;
    const p = g.state.player.pos;
    let vx = 0, vz = -ground;
    if (t.on) { const d = Math.max(0.01, Math.hypot(t.x - p.x, t.z - p.z)); vx = ((t.x - p.x) / d) * ground; vz = ((t.z - p.z) / d) * ground; }
    if (l.lake >= 0) {
      const inWater = waterAt(p.x, p.z) > 0;
      if (!g.state.player.boat && t.kind === 'canoe' && t.dist < 2) { g.state.player.boat = 1; g.bus.emit('board', {}); }
      else if (g.state.player.boat && !inWater && p.z < lakeCentreZ(l.lake)) { g.state.player.boat = 0; g.bus.emit('unboard', { swamped: false }); }
    }
    g.run(1 / 60, vx, vz);
  }
  ok(`${l.id} is won by following the arrow`, g.state.phase === 'won', `${g.state.phase} after ${g.state.time.toFixed(0)} s`);
}
{
  // The contract with the power-ups part: placed through it, taken by its event.
  const placed = []; let cleared = 0;
  const pickups = { placeQuest: (q) => { const h = { ...q, taken: false }; placed.push(h); return h; }, clearQuest: () => { cleared++; } };
  const g = rig({ pickups });
  g.c.start('pines-6'); g.run(0.1);
  ok('lanterns are handed to ctx.pickups as you near them', placed.length === 1 && placed[0].kind === 'lantern' && placed[0].z < -20, JSON.stringify(placed));
  placed[0].taken = true; g.bus.emit('quest', { kind: 'lantern', index: 0 }); g.run(0.1);
  ok('its event and its flag are one lantern, not two', g.c.objectives[0].value === 1);
  // Run straight past the second.
  g.state.player.pos.x = 760; g.state.player.pos.z = -100; g.run(0.1); g.run(0.1);
  ok('one you run past moves ahead of you again', g.c.target.on && g.c.target.z < g.state.player.pos.z - 10 && cleared >= 2, `target ${g.c.target.z.toFixed(0)}`);
}
{
  // Power-up levels: one always lying ahead, whatever the ordinary spawner does.
  const pool = [];
  const pickups = { placeQuest: () => null, clearQuest() {}, spawnPower: (kind, x, z) => { const p = { kind, x, z, active: true, taken: false }; pool.push(p); return p; } };
  const g = rig({ pickups });
  g.state.pickups = { enabled: null }; g.state.hazards = { enabled: null };
  g.c.start('peaks-4');
  let t = 0;
  while (g.state.phase === 'playing' && t++ < 60 * 90) {
    const a = g.c.target, p = g.state.player.pos;
    let vx = 0, vz = -ground * 0.5;
    if (a.on) { const d = Math.max(0.01, a.dist); vx = ((a.x - p.x) / d) * ground; vz = ((a.z - p.z) / d) * ground; }
    g.run(1 / 60, vx, vz);
    for (const q of pool) if (!q.taken && Math.hypot(q.x - p.x, q.z - p.z) < 1.4) { q.taken = true; g.bus.emit('powerup', { kind: q.kind }); }
  }
  ok('a power-up level keeps itself supplied', g.state.phase === 'won' && g.state.time < 45, `${g.state.phase} at ${g.state.time.toFixed(0)} s, ${pool.length} placed`);
  ok('power-ups on, hazards off in peaks-4', g.state.pickups.enabled === null && g.state.hazards.enabled.size === 0);
  g.c.start('pines-1');
  ok('neither in the first level', g.state.pickups.enabled.size === 0 && g.state.hazards.enabled.size === 0);
  g.bus.emit('start');
  ok('and endless has both back', g.state.pickups.enabled === null && g.state.hazards.enabled === null);
}
{
  const g = rig();
  g.bus.emit('start');
  ok('endless deals three missions', g.c.objectives.length === 3 && new Set(g.c.objectives.map((o) => o.type)).size >= 2);
  for (let i = 0; i < 12; i++) g.emeem();
  g.run(0.1); g.bus.emit('caught'); g.state.phase = 'dead';
  ok('a carried count survives the run', g.ctx.save.data.endless.slots[0].value === 12);
  g.bus.emit('restart');
  for (let i = 0; i < 18; i++) g.emeem();
  g.run(0.1);
  // Thirty emeems, and the eighteen this run are also fifteen points... which is e04, not dealt yet.
  ok('finishing one pays the bank once', g.ctx.save.data.bank === 10 && g.log.filter(([e]) => e === 'bank').length === 1, String(g.ctx.save.data.bank));
  ok('and says nothing about missionprogress', !g.log.some(([e]) => e === 'missionprogress'));
  g.bus.emit('caught'); g.state.phase = 'dead'; g.bus.emit('restart');
  ok('and is replaced next run', g.ctx.save.data.endless.slots[0].id === 'e04' && !g.c.objectives[0].done);
  ok('endless never wins or times out', (g.run(200), g.state.phase === 'playing'));
}
{
  const st = store();
  const g = rig({ store: st });
  ok('a locked look cannot be worn', g.c.chooseLook('marble') === false && g.state.cosmetic.id === 'default');
  for (const l of LEVELS.slice(0, 14)) g.ctx.save.data.stars[l.id] = 7;
  ok('an earned one can', g.c.chooseLook('marble') === true && g.state.cosmetic.id === 'marble' && g.state.cosmetic.roughness < 0.3);
  ok('and is still on after a reload', rig({ store: st }).state.cosmetic.id === 'marble');
}
for (const m of ENDLESS_MISSIONS) ok(`${m.id} is a real rule and pays`, !!RULES[m.type] && !RULES[m.type].hold && m.pay > 0 && m.n > 0);

console.log(fails.length ? `\n${fails.length} OF ${count} FAILED` : `\nAll ${count} campaign checks passed.`);
process.exit(fails.length ? 1 : 0);
