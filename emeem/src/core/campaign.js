/**
 * EMEEM - the campaign: thirty levels, the missions in them, and the rules that
 * judge them.
 *
 * NO THREE AND NO DOM, on purpose. Everything here is numbers and events, so
 * tools/campaign-node.mjs can prove every level completable in milliseconds in
 * plain node instead of in a ten-minute browser run. The only imports are the
 * tuning file and the biome clock, which are pure for the same reason.
 *
 * Three layers, top to bottom:
 *   1. DATA    - CHAPTERS, LEVELS, ENDLESS_MISSIONS, LOOKS.
 *   2. RULES   - one small object per objective type, fed events and a `view`
 *                (a plain record of numbers), touching nothing else.
 *   3. RUNTIME - createCampaign(ctx), which builds the view from the live game,
 *                places quest items, and decides won / failed.
 */
import { CONFIG } from './config.js';
import {
  FOREST, MOUNTAIN, BEACH, CITY, BOATS_PER_LAKE, LAKE_HALF_Z, SHORE_WARP_MAX,
  boatSpot, lakeIndex, lakeCentreZ, waterAt, inFallsVoid,
} from '../world/biome.js';
import { wetOrIce } from '../world/coast.js';

/* ===================================================================== data */

/**
 * `need` is the number of stars that opens the chapter. Each is a little over
 * half of what the chapters before it hold, so a player who only ever finishes
 * main objectives is asked to go back for some bonuses, and one who takes most
 * of them never notices a gate at all.
 */
export const CHAPTERS = [
  { id: 'pines', name: 'Whispering Pines', biome: FOREST, need: 0, line: 'Something small is glowing between the trees.' },
  { id: 'peaks', name: 'Broken Peaks', biome: MOUNTAIN, need: 8, line: 'Nothing grows tall up here. Nothing hides you either.' },
  { id: 'shore', name: 'Sunken Shore', biome: BEACH, need: 18, line: 'He can swim. You cannot.' },
  { id: 'city', name: 'Dead City', biome: CITY, need: 30, line: 'Everyone left. He stayed.' },
  { id: 'night', name: 'The Long Night', biome: -1, need: 44, line: 'Every place you know, with the lights out.' },
];

/**
 * THE LEVELS.
 *
 *   at      [x, z] of the spawn. Always inside the chapter's biome band; the
 *           node test walks biome.js to prove it, and that it is dry.
 *   sky     [time, weather], copied into state.env for the renderer.
 *   threat  [starting tier, highest tier, speed scale]. The ladder climbs from
 *           the starting tier with the score exactly as endless does, and stops
 *           at the cap - which is what keeps the late levels hard, not unfair:
 *           nothing above tier 6 is ever used.
 *   main    [type, amount, seconds allowed]. Meeting it ends the level.
 *   bonus   two of the same. Never one that contradicts the main objective.
 *   quest   steps of [kind, [metres ahead, metres right], ...]. Step one is
 *           measured from the spawn, later steps from wherever you stand when
 *           the step before them is finished.
 *   lake    this level's way forward is across that lake, so the tracker points
 *           at a canoe until you are over.
 */
const TABLE = [
  // ---------------------------------------------------- Whispering Pines
  {
    id: 'pines-1', name: 'Into the Pines', at: [0, 0], sky: ['day', 'clear'], threat: [0, 0, 0.85],
    hook: 'Five lights in the undergrowth. Something else is awake too.',
    tip: 'Run into an emeem and the hand pinches it.',
    main: ['collect', 5], bonus: [['under', 60], ['far', 4]],
  },
  {
    id: 'pines-2', name: 'Bad Fruit', at: [220, 0], sky: ['day', 'clear'], threat: [0, 1, 0.92],
    hook: 'Not everything that glows here wants to be picked.',
    tip: 'The big dull ones are amaams. Each costs you two points.',
    main: ['collect', 8], bonus: [['noamaam'], ['under', 75]],
  },
  {
    id: 'pines-3', name: 'Keep Moving', at: [-260, 0], sky: ['day', 'fog'], threat: [0, 1],
    hook: 'He is patient. Be somewhere else.',
    tip: 'He has to go round the trunks. Put trees between you.',
    main: ['survive', 45], bonus: [['collect', 10], ['noamaam']],
  },
  {
    id: 'pines-4', name: 'Stepping Stones', at: [520, 0], sky: ['day', 'clear'], threat: [0, 2],
    hook: 'The best ones sit up high, out of the wet.',
    tip: 'Jump for the emeems that sit on top of the rocks.',
    main: ['rock', 3], bonus: [['collect', 10], ['under', 100]],
  },
  {
    id: 'pines-5', name: 'The Long Trail', at: [-520, 0], sky: ['dusk', 'clear'], threat: [0, 2],
    hook: 'The path keeps going. So does he.',
    tip: 'Up the screen is forward. Only forward counts.',
    main: ['travel', 180], bonus: [['collect', 8], ['noamaam']],
  },
  {
    id: 'pines-6', name: 'Lantern Walk', at: [820, 0], sky: ['dusk', 'fog'], threat: [0, 2],
    hook: 'Three walkers came in with lanterns. Bring the lanterns home.',
    tip: 'Follow the arrow. It always points at the nearest lantern.',
    main: ['lantern', 3], bonus: [['collect', 10], ['under', 90]],
    quest: [['lantern', [34, -12], [72, 16], [110, -8]]],
  },
  // -------------------------------------------------------- Broken Peaks
  {
    id: 'peaks-1', name: 'Fool\'s Gold', at: [0, -540], sky: ['day', 'clear'], threat: [1, 2],
    hook: 'Worth nothing. Worth everything.',
    tip: 'A golden emeem slows him to a crawl for six seconds.',
    main: ['golden', 2], bonus: [['collect', 10], ['noamaam']],
  },
  {
    id: 'peaks-2', name: 'Loose Scree', at: [260, -540], sky: ['day', 'clear'], threat: [1, 3, 0.95],
    hook: 'Quick little things live under these stones.',
    tip: 'The small fast ones are worth three. Cut across their path.',
    main: ['score', 15], bonus: [['rock', 3], ['under', 90]],
  },
  {
    id: 'peaks-3', name: 'Close Shave', at: [-240, -924], sky: ['dusk', 'clear'], threat: [1, 2],
    hook: 'Let him think he has you.',
    tip: 'Let him come within three metres, then break away.',
    main: ['nearmiss', 2], bonus: [['collect', 10], ['golden', 1]],
  },
  {
    id: 'peaks-4', name: 'Borrowed Strength', at: [140, -924], sky: ['day', 'snow'], threat: [1, 3],
    hook: 'Somebody left their things up here. They will not mind.',
    tip: 'Power-ups last a few seconds. Take one when he is close.',
    main: ['powerup', 2], bonus: [['collect', 12], ['noamaam']],
  },
  {
    id: 'peaks-5', name: 'Above the Trees', at: [-420, -540], sky: ['day', 'snow'], threat: [1, 3],
    hook: 'No cover and a long way down.',
    tip: 'Hop the rocks. He has to walk round every one of them.',
    main: ['survive', 75], bonus: [['rock', 4], ['far', 4]],
    danger: ['rocks'],
    dangerTip: 'When a shadow grows on the ground, move. A rock is coming.',
  },
  {
    id: 'peaks-6', name: 'The Pass', at: [0, -920], sky: ['dusk', 'snow'], threat: [2, 3],
    hook: 'The pass closes with the light. Be through it.',
    tip: 'Reach the arch before the clock runs out.',
    main: ['exit', 1, 55], bonus: [['collect', 8], ['noamaam']],
    quest: [['gate', [165, 18]]],
    danger: ['rocks'],
  },
  // -------------------------------------------------------- Sunken Shore
  {
    id: 'shore-1', name: 'Soft Ground', at: [0, -636], sky: ['day', 'clear'], threat: [1, 2, 0.93],
    hook: 'Warm sand, wide sky, and one set of tracks too many.',
    tip: 'You can finish this one without leaving the ground. Try to.',
    main: ['collect', 15], bonus: [['nojump'], ['under', 90]],
  },
  {
    id: 'shore-2', name: 'Skin of the Water', at: [79, -1379], sky: ['day', 'clear'], threat: [1, 3],
    hook: 'The far side is only seventy metres away.',
    tip: 'Walk into a canoe to board it. The hull lasts thirteen seconds.',
    main: ['boat', 1], bonus: [['collect', 4], ['under', 45]], lake: 1,
  },
  {
    id: 'shore-3', name: 'Low Tide', at: [-220, -1024], sky: ['day', 'rain'], threat: [1, 3, 0.9],
    hook: 'The rain covers your sound. It covers his too.',
    tip: 'Save a golden emeem for when he is nearly on you.',
    main: ['survive', 60], bonus: [['golden', 2], ['noamaam']],
    danger: ['quicksand'],
    dangerTip: 'Dark wet sand sinks you if you stand still. Keep moving.',
  },
  {
    id: 'shore-4', name: 'The Buried Key', at: [320, -634], sky: ['dusk', 'clear'], threat: [1, 3, 0.95],
    hook: 'A gate with no wall, and a key with no owner.',
    tip: 'Key first. The gate only shows itself once you have it.',
    main: ['key', 2], bonus: [['collect', 12], ['noamaam']],
    quest: [['key', [36, -24]], ['gate', [48, 22]]],
    danger: ['quicksand'],
  },
  {
    id: 'shore-5', name: 'Storm Crossing', at: [22, -2535], sky: ['dusk', 'rain'], threat: [2, 3],
    hook: 'The weather has turned and the arch is on the other side.',
    tip: 'On foot the water kills you. Find a canoe.',
    main: ['exit', 1, 50], bonus: [['noswim'], ['collect', 6]], lake: 2,
    quest: [['gate', [118, 10]]],
  },
  {
    id: 'shore-6', name: 'Over the Edge', at: [28, -230], sky: ['dusk', 'clear'], threat: [2, 4],
    hook: 'The lake ends in cloud. Listen to it.',
    tip: 'Paddle straight on. Do not stop at the edge.',
    main: ['falls', 1], bonus: [['noswim'], ['collect', 6]], lake: 0,
  },
  // ----------------------------------------------------------- Dead City
  {
    id: 'city-1', name: 'Empty Streets', at: [0, -734], sky: ['day', 'fog'], threat: [2, 4],
    hook: 'You can hear him three streets over.',
    tip: 'He has to go round the slabs. Put one between you and keep moving.',
    main: ['collect', 18], bonus: [['nojump'], ['under', 100]],
  },
  {
    id: 'city-2', name: 'Rubble', at: [240, -1118], sky: ['dusk', 'clear'], threat: [2, 4],
    hook: 'What fell down still holds the light.',
    tip: 'From the top of a rock you can see the next one.',
    main: ['rock', 4], bonus: [['collect', 14], ['golden', 1]],
    danger: ['vents'],
    dangerTip: 'A steam vent throws you into the air, and slows him down.',
  },
  {
    id: 'city-3', name: 'Blackout', at: [-180, -734], sky: ['night', 'clear'], threat: [2, 4],
    hook: 'The power went first. Four lanterns are still burning.',
    tip: 'At night, listen for him. The roar tells you how close.',
    main: ['lantern', 4], bonus: [['collect', 12], ['noamaam']],
    quest: [['lantern', [22, -22], [40, 18], [58, -26], [76, 20]]],
    danger: ['vents'],
  },
  {
    id: 'city-4', name: 'Nerve', at: [0, -1118], sky: ['dusk', 'rain'], threat: [2, 3],
    hook: 'He is nearly as fast as you now. Nearly.',
    tip: 'Turn past a corner as he lunges. He cannot turn as tightly.',
    main: ['nearmiss', 3], bonus: [['golden', 1], ['noamaam']],
    danger: ['vents'],
  },
  {
    id: 'city-5', name: 'Overcharge', at: [420, -734], sky: ['night', 'rain'], threat: [3, 4],
    hook: 'The street still hums where the wires came down.',
    tip: 'Do not hoard. Using one early buys room for the next.',
    main: ['powerup', 3], bonus: [['collect', 16], ['far', 3]],
    danger: ['vents', 'mud'],
    dangerTip: 'Mud nearly halves your pace. It hardly slows him at all.',
  },
  {
    id: 'city-6', name: 'The Last Gate', at: [-320, -1114], sky: ['night', 'rain'], threat: [3, 5],
    hook: 'One way out, one key, and ninety seconds of light.',
    tip: 'Plan the key and the gate as one run, not two.',
    main: ['key', 2, 90], bonus: [['collect', 12], ['nojump']],
    quest: [['key', [44, 40]], ['gate', [84, -36]]],
    danger: ['vents', 'mud'],
  },
  // ------------------------------------------------------ The Long Night
  {
    id: 'night-1', name: 'Nightfall', at: [-120, -446], sky: ['night', 'clear'], threat: [3, 5], biome: FOREST,
    hook: 'You know these trees. They look different now.',
    tip: 'From here he starts angry. Move first, collect second.',
    main: ['survive', 90], bonus: [['collect', 20], ['noamaam']],
    danger: ['thorns'],
    dangerTip: 'Thorns halve your pace and cost a point a second. Go round.',
  },
  {
    id: 'night-2', name: 'Cold Gold', at: [300, -924], sky: ['night', 'snow'], threat: [3, 5], biome: MOUNTAIN,
    hook: 'Gold flashes. In the dark, so do you.',
    tip: 'A second golden emeem restarts the six seconds. Space them out.',
    main: ['golden', 4], bonus: [['rock', 4], ['collect', 16]],
    danger: ['rocks'],
  },
  {
    id: 'night-3', name: 'Black Water', at: [51, -1379], sky: ['night', 'rain'], threat: [2, 4], biome: BEACH,
    hook: 'You cannot see the far side. It is still there.',
    tip: 'Take what you need on the sand first. There is nothing on the water.',
    main: ['boat', 1], bonus: [['noswim'], ['collect', 8]], lake: 1,
  },
  {
    id: 'night-4', name: 'All the Way Round', at: [0, -446], sky: ['night', 'fog'], threat: [3, 4, 0.88], biome: FOREST,
    hook: 'Pines, peaks, shore, city. All of it, in one breath.',
    tip: 'Do not chase every light. Take the ones on your line.',
    main: ['travel', 400], bonus: [['collect', 20], ['nearmiss', 1]],
    danger: ['thorns', 'rocks', 'quicksand', 'vents', 'mud'],
  },
  {
    id: 'night-5', name: 'Nothing Left to Lose', at: [120, -1118], sky: ['night', 'fog'], threat: [3, 5, 0.95], biome: CITY,
    hook: 'He is starving. So are you.',
    tip: 'Small fast ones pay three. Golden ones keep you alive.',
    main: ['score', 28], bonus: [['golden', 3], ['noamaam']],
    danger: ['vents', 'mud'],
  },
  {
    id: 'night-6', name: 'First Light', at: [28, -230], sky: ['night', 'clear'], threat: [2, 4], biome: BEACH,
    hook: 'Over the water, over the edge, and through the last gate before dawn.',
    tip: 'The clock stops while you fall. Breathe.',
    main: ['key', 2, 110], bonus: [['collect', 14], ['noswim']], lake: 0,
    quest: [['key', [152, -14]], ['gate', [70, 18]]],
  },
];

/** One mission as an object: { type, n, limit }. */
const mission = (m) => ({ type: m[0], n: m[1] || 1, limit: m[2] || 0 });

/** Seconds of one kind, metres of another: the table above, unpacked and frozen. */
export const LEVELS = TABLE.map((t, i) => Object.freeze({
  id: t.id,
  n: i + 1,
  chapter: Math.floor(i / 6),
  slot: i % 6,
  name: t.name,
  hook: t.hook,
  tip: t.tip,
  /** The biome the spawn must be in. The Long Night names its own per level. */
  biome: t.biome != null ? t.biome : CHAPTERS[Math.floor(i / 6)].biome,
  spawn: Object.freeze({ x: t.at[0], z: t.at[1] }),
  env: Object.freeze({ time: t.sky[0], weather: t.sky[1] }),
  threat: Object.freeze({ start: t.threat[0], cap: t.threat[1], speed: t.threat[2] || 1 }),
  main: Object.freeze(mission(t.main)),
  bonus: Object.freeze(t.bonus.map(mission)),
  quest: t.quest || null,
  lake: t.lake != null ? t.lake : -1,
  /** Hazards allowed here, none unless listed, and the tip for a new one. */
  danger: Object.freeze(t.danger || []),
  dangerTip: t.dangerTip || '',
  /** Power-ups lie about from the level that teaches them onward. */
  powers: i >= TABLE.findIndex((x) => x.main[0] === 'powerup'),
}));

const BY_ID = new Map(LEVELS.map((l) => [l.id, l]));
/** A level by id ('pines-1') or by number (1..30), or null. */
export function levelById(id) {
  if (typeof id === 'number') return LEVELS[id - 1] || null;
  return BY_ID.get(id) || null;
}

/**
 * ENDLESS MISSIONS. Three at a time, in this order, for ever. `carry` ones keep
 * their count between runs, because a run lasts a minute and a target worth
 * having does not; the rest have to be done in one go.
 */
export const ENDLESS_MISSIONS = [
  { id: 'e01', type: 'collect', n: 30, carry: true, pay: 10 },
  { id: 'e02', type: 'survive', n: 45, pay: 10 },
  { id: 'e03', type: 'golden', n: 3, carry: true, pay: 15 },
  { id: 'e04', type: 'score', n: 15, pay: 10 },
  { id: 'e05', type: 'rock', n: 8, carry: true, pay: 15 },
  { id: 'e06', type: 'travel', n: 150, pay: 15 },
  { id: 'e07', type: 'nearmiss', n: 5, carry: true, pay: 20 },
  { id: 'e08', type: 'collect', n: 80, carry: true, pay: 25 },
  { id: 'e09', type: 'powerup', n: 4, carry: true, pay: 20 },
  { id: 'e10', type: 'score', n: 30, pay: 20 },
  { id: 'e11', type: 'survive', n: 100, pay: 25 },
  { id: 'e12', type: 'golden', n: 8, carry: true, pay: 25 },
  { id: 'e13', type: 'boat', n: 1, pay: 40 },
  { id: 'e14', type: 'travel', n: 300, pay: 35 },
  { id: 'e15', type: 'rock', n: 20, carry: true, pay: 30 },
];
const ENDLESS_BY_ID = new Map(ENDLESS_MISSIONS.map((m) => [m.id, m]));

/**
 * FIVE HANDS. `stone` is how much of the skin's own pink is taken out first: at
 * 0 `tint` only multiplies the photograph, at 1 it is the colour you get, with
 * the light and dark of every crease left in. `roughness` replaces the skin's,
 * and null leaves it alone; `metal` is how much of a metal it is.
 */
export const LOOKS = [
  { id: 'default', name: 'As found', need: 0, tint: 0xffffff, roughness: null, stone: 0, metal: 0 },
  { id: 'tanned', name: 'Tanned', need: 10, tint: 0xc08a60, roughness: 0.62, stone: 0.75, metal: 0 },
  { id: 'deep', name: 'Deep brown', need: 24, tint: 0x6a432e, roughness: 0.58, stone: 0.75, metal: 0 },
  { id: 'marble', name: 'Marble', need: 42, tint: 0xd2d0cb, roughness: 0.28, stone: 1, metal: 0 },
  { id: 'bronze', name: 'Bronze', need: 64, tint: 0xa06a34, roughness: 0.36, stone: 1, metal: 0.8 },
];

/* ============================================================== star keeping */

/**
 * Stars are a BITMASK per level - 1 main, 2 first bonus, 4 second - not a count.
 * A bonus missed today and taken tomorrow has to add up to three stars, and two
 * counts cannot be merged: 2 and 2 might be the same two stars or might not.
 */
export const starCount = (mask) => (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);

export function totalStars(stars) {
  let n = 0;
  for (const l of LEVELS) n += starCount((stars && stars[l.id]) | 0);
  return n;
}
/** Every star there is. */
export const MAX_STARS = LEVELS.length * 3;

export const chapterOpen = (ci, stars) => totalStars(stars) >= CHAPTERS[ci].need;

/** A chapter's first level opens with the chapter; the rest on one star before. */
export function levelOpen(id, stars) {
  const l = levelById(id);
  if (!l || !chapterOpen(l.chapter, stars)) return false;
  if (l.slot === 0) return true;
  return ((stars && stars[LEVELS[l.n - 2].id]) | 0) > 0;
}

/**
 * Where PLAY goes: the first open level with no star. If every open level is
 * finished and the next chapter is still shut, the first one short of three
 * stars, because that is the thing that opens the door. Null only at 90/90.
 */
export function nextLevel(stars) {
  let short = null;
  for (const l of LEVELS) {
    if (!levelOpen(l.id, stars)) continue;
    const m = (stars && stars[l.id]) | 0;
    if (m === 0) return l;
    if (!short && starCount(m) < 3) short = l;
  }
  return short;
}

export const lookById = (id) => LOOKS.find((l) => l.id === id) || LOOKS[0];

/* ==================================================================== rules */

/** An amaam is a penalty and a golden is worth nothing: neither is "an emeem". */
const isPrize = (e) => !e || typeof e.points !== 'number' || e.points > 0;
const isAmaam = (e) => !!e && (e.kind === 'amaam' || e.points < 0);

/** Metres that count as a near miss, and metres that count as getting away. */
export const NEAR_IN = 3;
export const NEAR_OUT = 6;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * One entry per objective type.
 *
 *   text(m)   the mission in words, for the briefing.
 *   short     one or two words, for the tracker.
 *   target(m) what `value` has to reach. Defaults to m.n.
 *   on        event name -> fn(o, payload, view)
 *   tick      fn(o, view), once per frame while the run is live
 *   hold      true for "never do X": it cannot be finished early, only broken,
 *             so it is judged when the level ends
 *   flow      true when the value creeps up by itself, so nobody announces it
 */
export const RULES = {
  collect: {
    text: (m) => `Collect ${plural(m.n, 'emeem', 'emeems')}`, short: 'Emeems',
    on: { collect(o, e) { if (isPrize(e)) o.value++; } },
  },
  golden: {
    text: (m) => `Take ${plural(m.n, 'golden emeem', 'golden emeems')}`, short: 'Golden',
    on: { collect(o, e) { if (e && e.kind === 'golden') o.value++; } },
  },
  score: {
    text: (m) => `Score ${m.n} points`, short: 'Score',
    tick(o, v) { o.value = v.score; },
  },
  survive: {
    text: (m) => `Survive ${m.n} seconds`, short: 'Survive', flow: true,
    tick(o, v) { o.value = v.time; },
  },
  travel: {
    text: (m) => `Travel ${m.n} metres`, short: 'Distance', flow: true,
    // The furthest you have been, not where you are: backing up to dodge him
    // must not take metres away that you have already run.
    tick(o, v) { if (v.ahead > o.value) o.value = v.ahead; },
  },
  rock: {
    text: (m) => `Take ${m.n} from the tops of rocks`, short: 'Rock tops',
    on: { collect(o, e, v) { if (isPrize(e) && v.perched) o.value++; } },
  },
  exit: {
    text: (m) => `Reach the arch within ${m.limit} seconds`, short: 'Reach the arch',
    target: () => 1,
    on: { questtaken(o, e) { if (e.kind === 'gate') o.value = 1; } },
  },
  boat: {
    text: () => 'Cross the lake by canoe', short: 'Cross the lake',
    target: () => 1,
    // Over the middle line, off the boat, and not because it sank. The far
    // shore takes the canoe back by itself, so paddling straight on does it.
    // Hopping out in the shallows and wading the last of it is a crossing too,
    // once you are ashore; hopping out in deep water is a swim.
    on: {
      unboard(o, e, v) {
        const sank = !!(e && e.swamped);
        o.armed = !sank && v.past && v.swim < 1;
        if (!sank && v.across) o.value = 1;
      },
    },
    tick(o, v) { if (o.armed && v.across) o.value = 1; },
  },
  falls: {
    text: () => 'Ride the waterfall', short: 'Over the edge',
    target: () => 1,
    on: { falls(o) { o.value = 1; } },
  },
  lantern: {
    text: (m) => `Find ${plural(m.n, 'lost lantern', 'lost lanterns')}`, short: 'Lanterns',
    on: { questtaken(o, e) { if (e.kind === 'lantern') o.value++; } },
  },
  key: {
    text: (m) => `Find the key and reach the gate${m.limit ? ` within ${m.limit} seconds` : ''}`,
    short: (o) => (o.value < 1 ? 'Find the key' : 'Reach the gate'),
    target: () => 2,
    on: {
      questtaken(o, e) {
        if (e.kind === 'key' && o.value < 1) o.value = 1;
        else if (e.kind === 'gate' && o.value >= 1) o.value = 2;
      },
    },
  },
  powerup: {
    text: (m) => `Use ${plural(m.n, 'power-up', 'power-ups')}`, short: 'Power-ups',
    on: {
      powerup(o) { o.value++; },
      // A build without the power-ups part still has one thing on the field
      // that works like one. Counting it keeps the level finishable.
      collect(o, e, v) { if (v.noPickups && e && e.kind === 'golden') o.value++; },
    },
  },
  nearmiss: {
    text: (m) => `Escape ${plural(m.n, 'near miss', 'near misses')}`, short: 'Near misses',
    // Two thresholds, so hovering at three metres is one near miss and not
    // sixty a second. Getting away is what scores, not getting close.
    tick(o, v) {
      if (v.dist < NEAR_IN) o.armed = true;
      else if (o.armed && v.dist > NEAR_OUT) { o.armed = false; o.value++; }
    },
  },
  noamaam: {
    text: () => 'Never touch an amaam', short: 'No amaams', hold: true,
    on: { collect(o, e) { if (isAmaam(e)) o.failed = true; } },
  },
  noswim: {
    text: () => 'Never swim', short: 'Stay dry', hold: true,
    // Half depth, not first contact. A canoe is moored in ankle-deep water, and
    // a rule that made it impossible to board one would be a trap.
    tick(o, v) { if (v.swim > 0.5) o.failed = true; },
  },
  nojump: {
    text: () => 'Never jump', short: 'No jumping', hold: true,
    on: { jump(o) { o.failed = true; } },
  },
  under: {
    text: (m) => `Finish within ${m.n} seconds`, short: 'Fast', hold: true,
    tick(o, v) { o.value = v.time; if (v.time > o.target) o.failed = true; },
  },
  far: {
    text: (m) => `Keep him more than ${m.n} metres away`, short: 'Keep away', hold: true,
    tick(o, v) { if (v.dist < o.target) o.failed = true; },
  },
};

/** A live objective for one mission. Plain data; `RULES[o.type]` is its behaviour. */
export function makeObjective(m) {
  const r = RULES[m.type];
  return {
    type: m.type,
    text: r.text(m),
    value: 0,
    target: r.target ? r.target(m) : m.n,
    limit: m.limit || 0,
    hold: !!r.hold,
    flow: !!r.flow,
    done: false,
    failed: false,
    armed: false,
  };
}

/** The tracker's word for it, which for the key changes halfway through. */
export function shortText(o) {
  const s = RULES[o.type].short;
  return typeof s === 'function' ? s(o) : s;
}

/** Latches `done`. A finished objective never comes undone, even if a score drops. */
function settle(o) {
  if (o.hold || o.done || o.failed) return;
  if (o.value >= o.target) { o.value = o.target; o.done = true; }
}

export function feedObjective(o, evt, payload, view) {
  if (o.done || o.failed) return;
  const on = RULES[o.type].on;
  if (on && on[evt]) { on[evt](o, payload, view); settle(o); }
}

export function tickObjective(o, view) {
  if (o.done || o.failed) return;
  const tick = RULES[o.type].tick;
  if (tick) { tick(o, view); settle(o); }
}

/** The star mask for a level whose main objective has just been met. */
export function judge(objectives) {
  let mask = 0;
  for (let i = 0; i < objectives.length; i++) {
    const o = objectives[i];
    // A "never do X" that was never done is done now, and not a moment sooner.
    if (o.hold && !o.failed) o.done = true;
    if (o.done) mask |= 1 << i;
  }
  return mask;
}

/* ================================================================== runtime */

/** Metres ahead at which a quest item is put down. Inside the part of the world
 *  that is always built and never re-rolled, so its spot stays clear. */
const PLACE_AHEAD = 60;
/** Run this far past one and it moves ahead of you again. The camera cannot turn
 *  round, so an item behind you is an item you cannot see. */
const MISSED_BY = 16;
/** Clear radius a thing needs. A gate is run THROUGH, so it needs a doorway. */
const CLEAR = { lantern: 1.3, key: 1.3, gate: 3.2 };
/** Half the opening of the arch, for a build where nothing else tests it. */
const GATE_HALF = 2.4;
/** Metres either side of the arch's own line that count as standing in it. */
const GATE_IN = 0.35;

const _lo = { x: 0, y: 0, z: 0 };
const _hi = { x: 0, y: 0, z: 0 };
const _hits = [];
const _spot = { x: 0, z: 0 };
const _boat = { x: 0, z: 0 };

/** Past this, lake `n` is behind you at every x. */
const farShoreZ = (n) => lakeCentreZ(n) - LAKE_HALF_Z - SHORE_WARP_MAX;

/** Is a disc of radius r here on dry, open, visible ground? */
export function spotClear(world, x, z, r) {
  if (inFallsVoid(x, z, r)) return false;
  if (waterAt(x, z) > 0 || waterAt(x + r, z) > 0 || waterAt(x - r, z) > 0
    || waterAt(x, z + r) > 0 || waterAt(x, z - r) > 0) return false;
  if (!world || !world.queryAABB) return true;
  const gy = CONFIG.world.groundY;
  _lo.x = x - r; _lo.y = gy + 0.05; _lo.z = z - r;
  _hi.x = x + r; _hi.y = gy + 3.2; _hi.z = z + r;
  return world.queryAABB(_lo, _hi, _hits).length === 0;
}

/**
 * The nearest clear spot to (x, z), spiralling out and never closer to the
 * player than asked for: a lantern that has to move moves on, not back.
 */
export function findSpot(world, x, z, r, out) {
  for (let ring = 0; ring < 14; ring++) {
    // Wider steps as it goes, so it is thorough near by and still gets off a
    // seventy-metre lake if that is where it was asked to start.
    const d = ring * 1.8 + ring * ring * 0.4;
    const n = ring === 0 ? 1 : 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.7;
      const px = x + Math.sin(a) * d;
      const pz = z - Math.abs(Math.cos(a)) * d;
      if (spotClear(world, px, pz, r)) { out.x = px; out.z = pz; return true; }
    }
  }
  out.x = x; out.z = z;
  return false;
}

/**
 * The live half. Built once by main.js as ctx.campaign.
 *
 * It owns no clock and no phase but two: it sets 'won' when a level's main
 * objective is met, and 'dead' when it no longer can be: time ran out, or the
 * lake it was about is behind you. Being caught is still the Protector's
 * business and still goes through the 'caught' event.
 */
export function createCampaign(ctx) {
  const { state, bus } = ctx;
  const save = ctx.save;

  /** Everything the rules are allowed to know, rebuilt in place every frame. */
  const view = {
    time: 0, score: 0, ahead: 0, dist: 99, swim: 0,
    perched: false, past: false, across: false, noPickups: true,
  };

  const target = { on: false, kind: '', x: 0, z: 0, dist: 0, bearing: 0 };

  const api = {
    CHAPTERS, LEVELS, LOOKS,
    /** The level being played, or null in endless. */
    level: null,
    /** 'idle' | 'running' | 'won' | 'failed' */
    status: 'idle',
    /** Why it failed: 'caught' | 'time' | 'missed' (past the lake, uncrossed). */
    reason: '',
    /** Main first, then the bonuses. In endless, the three running missions. */
    objectives: [],
    /** Seconds left on the clock, or -1 when this level has none. */
    timeLeft: -1,
    /** What the arrow points at: { on, kind, x, z, dist, bearing }. */
    target,
    /** Filled in on a win, for the results screen. */
    result: null,
    save,
    start, next, leave, onRunStart, update, chooseLook, applyLook,
    stars: () => totalStars(save.data.stars),
    nextLevel: () => nextLevel(save.data.stars),
    levelOpen: (id) => levelOpen(id, save.data.stars),
    chapterOpen: (ci) => chapterOpen(ci, save.data.stars),
    /** The level after this one if it can be played now, else null. */
    following,
  };

  // --------------------------------------------------------- run start / end
  /** Plays a level. Locks are the map's business, so a test can go anywhere. */
  function start(id) {
    const l = levelById(id);
    if (!l) return false;
    api.level = l;
    state.mode = 'campaign';
    state.spawn.x = l.spawn.x; state.spawn.z = l.spawn.z;
    state.env.time = l.env.time; state.env.weather = l.env.weather;
    state.threat.start = l.threat.start;
    state.threat.cap = l.threat.cap;
    state.threat.speed = l.threat.speed;
    // The power-ups part's two switches, if it is in this build. null means
    // "whatever endless would do", a Set means exactly these.
    if (state.pickups) state.pickups.enabled = l.powers ? null : new Set();
    if (state.hazards) state.hazards.enabled = new Set(l.danger);
    // 'restart', not 'start': that one means "a fresh endless run" to every
    // tool that has ever driven this game, and still does.
    bus.emit('restart');
    return true;
  }

  function following() {
    const l = api.level;
    const n = l ? LEVELS[l.n] : null;
    return n && levelOpen(n.id, save.data.stars) ? n : null;
  }

  /** Straight on to the level after this one. False if there is not one open. */
  function next() {
    const n = following();
    return n ? start(n.id) : false;
  }

  /**
   * Back to endless. Only undoes what a level did: a tool that sets its own
   * spawn and weather and then emits 'start' must still get what it asked for.
   */
  function leave() {
    keep();
    if (state.mode !== 'campaign') return;
    state.mode = 'endless';
    state.spawn.x = 0; state.spawn.z = 0;
    state.env.time = 'day'; state.env.weather = 'seasons';
    state.threat.start = 0; state.threat.cap = 99; state.threat.speed = 1;
    if (state.pickups) state.pickups.enabled = null;
    if (state.hazards) state.hazards.enabled = null;
    api.level = null;
    api.status = 'idle';
    api.result = null;
  }

  // ------------------------------------------------------------ quest items
  /** One per thing to find: { kind, step, x, z, placed, taken, handle }. */
  const items = [];
  let step = 0;
  let recheck = 0;

  function resetQuest() {
    items.length = 0;
    step = 0;
    recheck = 0;
    if (ctx.pickups && ctx.pickups.clearQuest) ctx.pickups.clearQuest();
    if (api.level && api.level.quest) openStep(state.spawn.x, state.spawn.z);
  }

  /** Lays out the current step's items ahead of (ax, az). Allocates; runs rarely. */
  function openStep(ax, az) {
    const q = api.level.quest[step];
    if (!q) return;
    for (let i = 1; i < q.length; i++) {
      items.push({
        kind: q[0], step, x: ax + q[i][1], z: az - q[i][0],
        placed: false, taken: false, handle: null,
        /** Which side of an arch you were on last frame, or 0. */
        side: 0,
      });
    }
  }

  function put(it) {
    findSpot(ctx.world, it.x, it.z, CLEAR[it.kind], _spot);
    it.x = _spot.x; it.z = _spot.z;
    it.placed = true;
    it.handle = ctx.pickups && ctx.pickups.placeQuest
      ? ctx.pickups.placeQuest({ kind: it.kind, x: it.x, z: it.z }) || null : null;
    if (it.handle) { it.x = it.handle.x; it.z = it.handle.z; }
  }

  /** The contract can only clear ALL quest items, so moving one means laying out
   *  every one still to be found again. */
  function putAgain() {
    if (ctx.pickups && ctx.pickups.clearQuest) ctx.pickups.clearQuest();
    for (const it of items) if (it.placed && !it.taken) put(it);
  }

  function take(it) {
    if (it.taken) return;
    it.taken = true;
    feed('questtaken', it);
    for (const o of items) if (!o.taken) return;
    step++;
    openStep(state.player.pos.x, state.player.pos.z);
  }

  function updateQuest(dt) {
    const p = state.player.pos;
    let moved = false;
    recheck -= dt;
    const look = recheck <= 0;
    if (look) recheck = 0.5;

    // Backwards, because taking the last one of a step appends the next step.
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.taken) continue;
      // The part that draws it may shift it once the ground there exists.
      if (it.handle) { it.x = it.handle.x; it.z = it.handle.z; }
      if (!it.placed) {
        if (p.z - it.z < PLACE_AHEAD) put(it);
        continue;
      }
      const dx = p.x - it.x;
      const dz = p.z - it.z;
      // The power-ups part says so, or - in a build without it - you are
      // standing on it. The arch is tested here either way: running through a
      // doorway four metres wide and having it not count is not a near miss,
      // it is a bug. THROUGH, though: from one side to the other, or stood in
      // it. Winning a metre short of the thing you were told to reach looks
      // like the game gave up waiting.
      let through = false;
      if (it.kind === 'gate') {
        const side = dz >= 0 ? 1 : -1;
        through = Math.abs(dx) < GATE_HALF && (Math.abs(dz) < GATE_IN || (it.side !== 0 && it.side !== side && Math.abs(dz) < 3));
        it.side = side;
      }
      const touch = !it.handle && it.kind !== 'gate' && dx * dx + dz * dz < 2.2;
      if ((it.handle && it.handle.taken) || through || touch) { take(it); continue; }

      if (it.z - p.z > MISSED_BY) {
        // Alternates sides by distance so a string of misses is not a line.
        it.x = p.x + (Math.floor(-p.z) % 2 ? 9 : -9);
        it.z = p.z - 40;
        it.side = 0;
        moved = true;
      } else if (look && !it.handle && !spotClear(ctx.world, it.x, it.z, CLEAR[it.kind] * 0.6)) {
        moved = true;
      }
    }
    if (moved) putAgain();
  }

  /** 'quest' from the power-ups part. It names a kind, so take the nearest. */
  function onQuest(e) {
    if (state.phase !== 'playing' || api.status !== 'running' || !e) return;
    const p = state.player.pos;
    let best = null;
    let bd = Infinity;
    for (const it of items) {
      if (it.taken || !it.placed || it.kind !== e.kind) continue;
      if (e.handle && it.handle === e.handle) { best = it; break; }
      // One the part has already marked wins over one that is merely nearer.
      const d = Math.hypot(it.x - p.x, it.z - p.z) - (it.handle && it.handle.taken ? 1e6 : 0);
      if (d < bd) { bd = d; best = it; }
    }
    if (best) take(best);
  }

  // -------------------------------------------------------- power-up supply
  /**
   * A level ABOUT using power-ups cannot wait for them to turn up: endless drops
   * one every 45 seconds or so, which is a long time to be told to find three.
   * So while the objective is open there is always one lying ahead of you.
   */
  const SUPPLY = ['boots', 'magnet', 'shield', 'decoy', 'hourglass'];
  const SUPPLY_FIRST = 6;
  const SUPPLY_EVERY = 14;
  let supplyAt = 0;
  let supplied = 0;
  let supply = null;

  function updateSupply() {
    const p = state.player.pos;
    if (supply && (supply.taken || !supply.active || supply.z - p.z > MISSED_BY)) {
      // Missed one? The next is not a punishment for it, so it comes at once.
      supplyAt = state.time + (supply.taken ? SUPPLY_EVERY - 4 : 1);
      supply = null;
    }
    if (supply || state.time < supplyAt || api.objectives[0].type !== 'powerup') return;
    if (!ctx.pickups || !ctx.pickups.spawnPower || state.player.boat) return;
    const side = supplied % 2 ? 7 : -7;
    if (!findSpot(ctx.world, p.x + side, p.z - 36, 1.4, _spot)) return;
    supply = ctx.pickups.spawnPower(SUPPLY[supplied % SUPPLY.length], _spot.x, _spot.z);
    if (supply) supplied++; else supplyAt = state.time + 2;
  }

  // ------------------------------------------------------------- the arrow
  /**
   * This level's canoes: where each one is, and whether it is any use. They
   * start at their moorings; after that the boats themselves are asked, because
   * one you have been in is wherever you left it, and only they know if it can
   * be boarded again. Asked on getting out and not every frame - it allocates.
   */
  const canoes = [];
  for (let i = 0; i < BOATS_PER_LAKE; i++) canoes.push({ x: 0, z: 0, gone: false });
  function moorCanoes() {
    const l = api.level;
    if (!l || l.lake < 0) return;
    for (let i = 0; i < BOATS_PER_LAKE; i++) {
      boatSpot(l.lake, i, _boat);
      canoes[i].x = _boat.x; canoes[i].z = _boat.z; canoes[i].gone = false;
    }
  }
  bus.on('unboard', () => {
    const now = ctx.boats && ctx.boats.debug ? ctx.boats.debug() : null;
    if (!api.level || !now || !now.boats) return;
    for (let i = 0; i < canoes.length && i < now.boats.length; i++) {
      canoes[i].x = now.boats[i].x; canoes[i].z = now.boats[i].z; canoes[i].gone = !!now.boats[i].taken;
      // A full hull goes about 114 metres. One that would sink on the way over is
      // no use to you, even though it still floats.
      if (now.boats[i].hull * 100 < canoes[i].z - farShoreZ(api.level.lake)) canoes[i].gone = true;
    }
  });

  function aim(kind, x, z) {
    const p = state.player.pos;
    const dx = x - p.x;
    const dz = z - p.z;
    target.on = true;
    target.kind = kind;
    target.x = x; target.z = z;
    target.dist = Math.hypot(dx, dz);
    // 0 is up the screen, which is -Z and always will be, +90 is right.
    target.bearing = Math.atan2(dx, -dz) * 180 / Math.PI;
  }

  function updateTarget() {
    target.on = false;
    const l = api.level;
    if (!l) return;
    const p = state.player.pos;
    if (l.lake >= 0) {
      const mid = lakeCentreZ(l.lake);
      const far = farShoreZ(l.lake);
      // Over is over the middle and standing on dry ground, wherever the shore
      // happens to bend to at this x.
      const over = p.z < far || (p.z < mid && !state.player.boat && waterAt(p.x, p.z) <= 0);
      if (!over) {
        if (state.player.boat) { aim('shore', p.x, far); return; }
        // From the land, the nearest canoe however far it is. Out in the water,
        // one you could reach; failing that, which way is out.
        const reach = p.z < mid + LAKE_HALF_Z - SHORE_WARP_MAX - 8 ? 14 : Infinity;
        let bx = p.x, bz = far, bd = reach, kind = 'shore';
        for (let i = 0; i < canoes.length; i++) {
          const b = canoes[i];
          if (b.gone) continue;
          const d = Math.hypot(b.x - p.x, b.z - p.z);
          if (d < bd) { bd = d; bx = b.x; bz = b.z; kind = 'canoe'; }
        }
        aim(kind, bx, bz);
        return;
      }
    }
    let best = null;
    let bd = Infinity;
    for (const it of items) {
      if (it.taken) continue;
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      if (d < bd) { bd = d; best = it; }
    }
    if (best) aim(best.kind, best.x, best.z);
    else if (supply) aim('powerup', supply.x, supply.z);
  }

  // ------------------------------------------------------------- rock tops
  /**
   * WAS IT ON A ROCK? The 'collect' event does not say, and by the time it fires
   * the magnet has already dragged the thing off its perch and into the claw. So
   * while the nearest prize is still outside the magnet - where its height is
   * its own - remember where it sat if it sat higher than any ground one bobs.
   *
   * An event that does carry `perch` is believed outright.
   */
  // A golden one rides a little prouder than the rest, so this clears ITS bob:
  // half a metre of rock lifts anything past it within one swing.
  const PERCH_Y = CONFIG.emeem.hoverY + CONFIG.emeem.bobHeight + 0.16;
  const PERCHES = 4;
  const seen = [];
  for (let i = 0; i < PERCHES; i++) seen.push({ x: 0, z: 0, t: -1 });
  let seenAt = 0;

  /** The ground HERE. Flat in one build of the world and duned in another, and
   *  the top of a dune is not the top of a rock. */
  function groundAt(x, z) {
    return ctx.world && ctx.world.sampleGroundY ? ctx.world.sampleGroundY(x, z) : CONFIG.world.groundY;
  }

  function watchPerches() {
    const p = state.player;
    if (!p.hasNearestEmeem || p.nearestEmeemDist < CONFIG.emeem.magnetRadius) return;
    if (p.nearestEmeem.y - CONFIG.world.groundY < PERCH_Y) return;
    const nx = p.nearestEmeem.x;
    const nz = p.nearestEmeem.z;
    if (p.nearestEmeem.y - groundAt(nx, nz) < PERCH_Y) return;
    for (const s of seen) {
      if (s.t >= 0 && Math.hypot(s.x - nx, s.z - nz) < 0.8) { s.t = state.time; return; }
    }
    const s = seen[seenAt];
    seenAt = (seenAt + 1) % PERCHES;
    s.x = nx; s.z = nz; s.t = state.time;
  }

  function wasPerched(e) {
    if (e && e.perch != null) return !!e.perch;
    const pp = state.player.pos;
    const x = e && Number.isFinite(e.x) ? e.x : (e && e.position ? e.position.x : pp.x);
    const z = e && Number.isFinite(e.z) ? e.z : (e && e.position ? e.position.z : pp.z);
    for (const s of seen) {
      if (s.t >= 0 && Math.hypot(s.x - x, s.z - z) < CONFIG.emeem.magnetRadius) { s.t = -1; return true; }
    }
    // Up off the ground with a hoppable top beside you: on a rock, or in the
    // jump that reaches one.
    if (!ctx.world || !ctx.world.queryAABB) return false;
    const gy = groundAt(pp.x, pp.z);
    if (pp.y - gy < 0.45) return false;
    _lo.x = x - 1.3; _lo.y = gy + 0.45; _lo.z = z - 1.3;
    _hi.x = x + 1.3; _hi.y = gy + 2.6; _hi.z = z + 1.3;
    ctx.world.queryAABB(_lo, _hi, _hits);
    for (let i = 0; i < _hits.length; i++) if (_hits[i].max.y - gy < 2.6) return true;
    return false;
  }

  // ---------------------------------------------------------------- feeding
  function refreshView() {
    const p = state.player;
    view.time = state.time;
    view.score = state.score | 0;   // as the HUD does: a broken number must not win a level
    // The falls set you down a long way on. That was falling, not running.
    view.ahead = state.spawn.z - p.pos.z - (ctx.falls && ctx.falls.carried ? ctx.falls.carried() : 0);
    view.dist = state.monster.distanceToPlayer;
    view.swim = p.boat ? 0 : wetOrIce(p.pos.x, p.pos.z, state.env);      // the sea counts as well: world/coast.js
    view.noPickups = !ctx.pickups;
    const n = lakeIndex(p.pos.z);
    // Past the middle AND out of the water. Hopping overboard one metre past
    // halfway is not a crossing.
    view.past = n >= 0 && p.pos.z < lakeCentreZ(n);
    view.across = view.past && waterAt(p.pos.x, p.pos.z) < 0.35;
  }

  function feed(evt, payload) {
    // Not gated on 'playing' alone: 'falls' is emitted with the phase already
    // handed to the cutscene, and it is the whole point of its level.
    if (api.status !== 'running' || (state.phase !== 'playing' && state.phase !== 'falling')) return;
    refreshView();
    view.perched = evt === 'collect' && isPrize(payload) && wasPerched(payload);
    const list = api.objectives;
    for (let i = 0; i < list.length; i++) {
      feedObjective(list[i], evt, payload, view);
      report(i);
    }
  }

  /** What was last told to the rest of the game, per objective. */
  const told = [];
  const news = { index: 0, value: 0, target: 0, done: false, failed: false };

  /**
   * Tells everyone when a number has moved. A clock and a distance move every
   * frame, so those are told in tenths; everything else is told every time.
   */
  function report(i) {
    const o = api.objectives[i];
    const t = told[i];
    const v = o.flow ? Math.floor((o.value / o.target) * 10) : Math.floor(o.value);
    if (t.v === v && t.done === o.done && t.failed === o.failed) return;
    const quiet = o.type === 'under' && t.done === o.done && t.failed === o.failed;
    t.v = v;
    const finished = o.done && !t.done;
    t.done = o.done; t.failed = o.failed;
    if (quiet) return;
    news.index = i;
    news.value = Math.min(o.target, Math.floor(o.value));
    news.target = o.target;
    news.done = o.done;
    news.failed = o.failed;
    if (api.level) bus.emit('missionprogress', news);
    else if (finished) payOut(i);
  }

  for (const evt of ['collect', 'jump', 'powerup', 'falls', 'unboard']) {
    bus.on(evt, (e) => feed(evt, e));
  }
  bus.on('quest', onQuest);
  bus.on('caught', () => finishRun('caught'));

  // -------------------------------------------------------------- endless
  /**
   * Fills the three slots. A finished one is swapped for the next in the list
   * at the START of a run, so it stays on the game-over card as finished.
   */
  function dealEndless() {
    const e = save.data.endless;
    for (let i = 0; i < 3; i++) {
      const s = e.slots[i];
      if (s && !s.done && ENDLESS_BY_ID.has(s.id)) continue;
      for (let guard = 0; guard < ENDLESS_MISSIONS.length; guard++) {
        const m = ENDLESS_MISSIONS[e.next % ENDLESS_MISSIONS.length];
        e.next = (e.next + 1) % ENDLESS_MISSIONS.length;
        if (e.slots.some((o, j) => j !== i && o && o.id === m.id)) continue;
        e.slots[i] = { id: m.id, value: 0, done: false };
        break;
      }
    }
  }

  function endlessObjectives() {
    return save.data.endless.slots.map((s) => {
      const m = ENDLESS_BY_ID.get(s.id);
      const o = makeObjective(m);
      if (!m.carry && (m.type === 'score' || m.type === 'survive' || m.type === 'travel')) o.text += ' in one run';
      o.value = m.carry ? Math.min(s.value, o.target) : 0;
      o.done = s.done;
      o.pay = m.pay;
      return o;
    });
  }

  /** The three as they stand, without starting anything: for the menus. */
  api.endlessMissions = () => {
    if (state.mode === 'endless' && api.status !== 'idle') return api.objectives;
    dealEndless();
    return endlessObjectives();
  };

  function payOut(i) {
    const s = save.data.endless.slots[i];
    if (!s || s.done) return;
    s.done = true;
    const o = api.objectives[i];
    s.value = o.target;
    save.data.bank += o.pay;
    save.flush();
    bus.emit('bank', { index: i, pay: o.pay, bank: save.data.bank, text: o.text });
  }

  /**
   * Banks what an endless run has done towards its missions so far. Being caught
   * is not the only way one ends: it can be stopped from the pause card, or the
   * page can be closed on it.
   */
  function keep() {
    if (api.status === 'running' && !api.level && state.mode !== 'campaign' && api.objectives.length
      && (state.phase === 'playing' || state.phase === 'falling')) keepEndless();
  }
  api.keep = keep;

  function keepEndless() {
    const slots = save.data.endless.slots;
    for (let i = 0; i < api.objectives.length; i++) {
      const m = ENDLESS_BY_ID.get(slots[i].id);
      if (m.carry && !slots[i].done) slots[i].value = Math.floor(api.objectives[i].value);
    }
    save.flush();
  }

  // ------------------------------------------------------------- lifecycle
  /** Called by main.js at the END of startRun, when the world is standing. */
  function onRunStart() {
    api.result = null;
    api.reason = '';
    api.status = 'running';
    if (state.mode === 'campaign' && api.level) {
      const l = api.level;
      api.objectives = [makeObjective(l.main), ...l.bonus.map(makeObjective)];
    } else {
      api.level = null;
      dealEndless();
      api.objectives = endlessObjectives();
    }
    told.length = 0;
    for (const o of api.objectives) told.push({ v: Math.floor(o.value), done: o.done, failed: false });
    for (const s of seen) s.t = -1;
    moorCanoes();
    supply = null; supplied = 0; supplyAt = SUPPLY_FIRST;
    resetQuest();
    api.timeLeft = api.level && api.level.main.limit ? api.level.main.limit : -1;
    refreshView();
    updateTarget();
  }

  function finishRun(reason) {
    if (api.status !== 'running') return;
    api.status = 'failed';
    api.reason = reason;
    target.on = false;
    if (!api.level) keepEndless();
    else bus.emit('missionfailed', { level: api.level.id, reason });
  }

  function win() {
    const l = api.level;
    api.status = 'won';
    state.phase = 'won';
    target.on = false;
    const mask = judge(api.objectives);
    const before = totalStars(save.data.stars);
    const had = save.data.stars[l.id] | 0;
    save.data.stars[l.id] = had | mask;
    save.flush();
    const after = totalStars(save.data.stars);
    api.result = {
      level: l,
      mask,
      stars: starCount(mask),
      had,
      total: after,
      time: state.time,
      emeems: state.stats.emeems,
      // What this win opened. Empty nearly always, which is why it is worth
      // a line on the card when it is not.
      chapters: CHAPTERS.filter((c) => before < c.need && after >= c.need),
      looks: LOOKS.filter((k) => before < k.need && after >= k.need),
      next: following(),
    };
    bus.emit('missioncomplete', { level: l.id, stars: api.result.stars });
  }

  /** Once per frame from main.js, after everything has moved. */
  function update(dt) {
    if (state.phase !== 'playing' || api.status !== 'running') return;
    refreshView();
    view.perched = false;
    watchPerches();
    const list = api.objectives;
    for (let i = 0; i < list.length; i++) { tickObjective(list[i], view); report(i); }
    if (!api.level) return;

    if (items.length) updateQuest(dt);
    updateSupply();
    updateTarget();

    const main = list[0];
    // Won before lost: a gate reached on the last frame of the clock is reached.
    if (main.done) { win(); return; }
    // The lake is behind you and the one thing you had to do was on it. There is
    // no other way for this level to end but being caught, so say so now. The
    // margin leaves the waterfall room to take over at the lip.
    if ((main.type === 'boat' || main.type === 'falls') && state.player.pos.z < farShoreZ(api.level.lake) - 6) {
      state.phase = 'dead';
      finishRun('missed');
      return;
    }
    if (main.limit) {
      api.timeLeft = Math.max(0, main.limit - state.time);
      if (state.time >= main.limit) {
        state.phase = 'dead';
        finishRun('time');
      }
    } else if (main.type === 'survive') {
      api.timeLeft = Math.max(0, main.target - state.time);
    }
  }

  // ------------------------------------------------------------ hand looks
  /** Publishes the chosen look. Mutated, never replaced, like all of `state`. */
  function applyLook() {
    let k = lookById(save.data.look);
    if (totalStars(save.data.stars) < k.need) k = LOOKS[0];
    state.cosmetic.id = k.id;
    state.cosmetic.tint = k.tint;
    state.cosmetic.roughness = k.roughness;
    state.cosmetic.stone = k.stone;
    state.cosmetic.metal = k.metal;
    return k;
  }

  function chooseLook(id) {
    const k = lookById(id);
    if (k.id !== id || totalStars(save.data.stars) < k.need) return false;
    save.data.look = id;
    save.flush();
    applyLook();
    bus.emit('look', { id });
    return true;
  }

  applyLook();
  return api;
}
