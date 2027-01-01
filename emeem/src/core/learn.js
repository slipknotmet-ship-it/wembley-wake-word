import { SHORT, LONG, TEAM, WORDS, fair, pieces, alike, mirrored, seemly, TEAMS } from '../learn/words.js';
import { SHAPE_NAMES } from '../learn/glyphs.js';

/**
 * core/learn.js - the rules of Learn mode, and nothing else.
 *
 * What is asked, what lies about to answer it with, what counts, what comes back
 * and when, how hard it gets, and what is kept. No three, no DOM and no clock in
 * here, and the dice are seeded, so tools/learn-node.mjs plays ten thousand
 * rounds of it in a second.
 *
 * Nothing in this file ever says "wrong". A sign that is not wanted yet says what
 * it is, and goes back to lie in the grass; and after that there is a little more
 * help on the card, and then a little less to choose from, until it cannot be
 * missed. So whoever goes on gets there, always.
 *
 * A QUESTION is a line of text, "make:10:6" or "spell:ship", because a line of
 * text can be kept, counted and asked again next week.
 */

export const LEARN_KEY = 'emeem.learn';
export const LEARN_VERSION = 1;
export const KINDS = ['numbers', 'words', 'remember'];
export const CHOICES = [...KINDS, 'mix'];
/** Rounds until something that was missed is asked again; and after these, the next day. */
export const AGAIN = [2, 5, 12];
/** Minutes before a break that a parent can choose. 0 is never. */
export const MINUTES = [10, 15, 20, 30, 0];
export const MOST_SIGNS = 7;
/** Where the easy ones come in: below this share of right answers, how fast, and how many at the most. */
const EASE = [1, 3, 0.85];

const range = (a, b, f = (i) => i) => { const o = []; for (let i = a; i <= b; i++) o.push(f(i)); return o; };
const cross = (a, b, f) => a.flatMap((x) => b.map((y) => f(x, y))).filter(Boolean);
const flip = (n) => (n > 9 ? +String(n).split('').reverse().join('') : n);
const by = (f) => (a, b) => f(a) - f(b);
const split = (id) => id.split(':');

/**
 * What is so, now that it has been found: "4 + 6 = 10". This is the line that is to
 * be taken home, so it stands on the card when the question is done. '' where what
 * was found stands there anyway.
 */
export function factOf(q) {
  const [what, a, b] = split(q.id), A = +a, B = +b;
  if (what === 'make') return `${[...(B ? [b] : []), ...q.got].join(' + ')} = ${a}`;
  if (what === 'more') return `${b} is more`;
  if (what === 'add') return `${a} + ${b} = ${A + B}`;
  if (what === 'take') return `${a} \u2212 ${b} = ${A - B}`;
  if (what === 'times') return `${a} \u00d7 ${b} = ${A * B}`;
  if (what === 'count' || what === 'by') return [...(q.from ? [q.from] : []), ...q.want].join(', ');
  return '';
}

/* ------------------------------------------------------------------ steps
 * In the order they are learnt at school. `pool` is everything a step can ask,
 * the easier ones first; `n` how many of them make a round of it.
 */
const times = (lo, hi) => cross(range(2, hi), range(2, hi), (a, b) => (a > lo || b > lo ? `times:${a}:${b}` : '')).sort(by((s) => { const [, a, b] = split(s); return a * b; }));
const skips = [2, 5, 10].flatMap((s) => range(0, 7, (k) => `by:${s}:${k * s}`)).sort(by((s) => +split(s)[2] / +split(s)[1]));
const sums = cross(range(2, 10), range(2, 10), (a, b) => `add:${a}:${b}`).sort(by((s) => { const [, a, b] = split(s); return +a + +b - (a === b ? 3 : 0); }));
const less = cross(range(5, 20), range(1, 10), (a, b) => (b < a && a - b <= 12 ? `take:${a}:${b}` : '')).sort(by((s) => { const [, a, b] = split(s); return +a + +b; }));
const pairs = cross(range(1, 20), range(1, 20), (a, b) => (a < b && flip(a) !== b ? `more:${a}:${b}` : '')).sort(by((s) => { const [, a, b] = split(s); return +b * 2 - (b - a) * 1.5; }));
const spell = (w) => `spell:${w}`;

export const STEPS = {
  numbers: [
    { id: 'count', name: 'Count to 10', n: 2, pool: range(0, 7, (a) => `count:${a}`) },
    { id: 'more', name: 'Which is more', n: 5, pool: pairs },
    { id: 'make5', name: 'Make 5', n: 4, pool: ['make:5:4', 'make:5:3', 'make:5:2', 'make:5:1', 'make:5:0'] },
    { id: 'make10', name: 'Make 10', n: 4, pool: ['make:10:9', 'make:10:5', 'make:10:8', 'make:10:0', 'make:10:7', 'make:10:6', 'make:10:1', 'make:10:4', 'make:10:3', 'make:10:2'] },
    { id: 'add20', name: 'Add to 20', n: 4, pool: sums },
    { id: 'take20', name: 'Take away to 20', n: 4, pool: less },
    { id: 'by', name: 'Count by 2, 5, 10', n: 2, pool: skips },
    { id: 'only', name: 'Find the 2s, 5s, 10s', n: 2, pool: ['only:10:1', 'only:5:1', 'only:2:1', 'only:5:4', 'only:2:4', 'only:2:6', 'only:5:7'] },
    { id: 'only34', name: 'Find the 3s, 4s', n: 2, pool: ['only:3:1', 'only:4:1', 'only:3:3', 'only:4:3', 'only:3:5', 'only:4:5'] },
    { id: 'times5', name: 'Times to 5 \u00d7 5', n: 4, pool: times(0, 5) },
    { id: 'times10', name: 'Times to 10 \u00d7 10', n: 4, pool: times(5, 10) },
  ],
  words: [
    { id: 'miss', name: 'One missing letter', n: 4, pool: [0, 2, 1].flatMap((i) => SHORT.map((w) => `miss:${w}:${i}`)) },
    { id: 'short', name: 'Short words', n: 3, pool: SHORT.filter(fair).map(spell) },
    { id: 'long', name: 'Four, five letters', n: 2, pool: [...LONG].filter(fair).sort(by((w) => w.length)).map(spell) },
    { id: 'team', name: 'Words with sh, ch, th', n: 2, pool: [...TEAM].filter(fair).sort(by((w) => w.length)).map(spell) },
  ],
  remember: [
    { id: 'mem3', name: 'Three things', n: 2, pool: ['mem:3'] },
    { id: 'mem4', name: 'Four things', n: 2, pool: ['mem:4'] },
    { id: 'mem5', name: 'Five things', n: 2, pool: ['mem:5'] },
  ],
};
/** The very first round climbs these one at a time, and where it stops is where you start. */
const LADDER = {
  numbers: [[1, 'more:3:8'], [3, 'make:10:5'], [4, 'add:7:5'], [5, 'take:13:4'], [6, 'by:5:10'], [9, 'times:3:4']],
  words: [[0, 'miss:cat:0'], [1, 'spell:sun'], [2, 'spell:frog'], [3, 'spell:ship']],
};

/* ---------------------------------------------------------------- the kept */

const blank = () => ({
  v: LEARN_VERSION,
  rounds: 0,                 // how many were ever finished: what "after five rounds" is counted in
  brave: 0,
  minutes: 20,
  played: 0, at: 0,          // seconds since the last break, and when that was written down
  step: { numbers: 0, words: 0, remember: 0 },
  top: { numbers: -1, words: -1, remember: -1 },
  placed: { numbers: false, words: false, remember: true },
  tried: {},                 // kinds of round that were ever finished
  log: {},                   // step id -> [asked, '1101...' the last ten]
  facts: {},                 // question -> [asked, right]
  due: {},                   // question -> [how many times it has come back, round, day]
});
const whole = (v, lo, hi, d) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : d);
const KNOWN = new Map();
for (const kind of KINDS) STEPS[kind].forEach((s, i) => s.pool.forEach((id) => KNOWN.set(id, { kind, i })));
/** Which step something belongs to. Anything that cannot be asked belongs to none. */
export const homeOf = (id) => KNOWN.get(id) || null;

/** Whatever was read, made into something that can be played with. */
export function tidy(raw) {
  const o = blank();
  if (!raw || typeof raw !== 'object' || raw.v !== LEARN_VERSION) return o;
  o.rounds = whole(raw.rounds, 0, 1e7, 0); o.brave = whole(raw.brave, 0, 1e7, 0);
  o.minutes = MINUTES.includes(raw.minutes) ? raw.minutes : 20;
  o.played = whole(raw.played, 0, 86400, 0); o.at = whole(raw.at, 0, 1e15, 0);
  for (const k of KINDS) {
    const last = STEPS[k].length - 1;
    o.step[k] = whole(raw.step && raw.step[k], 0, last, 0);
    o.top[k] = whole(raw.top && raw.top[k], -1, last, -1);
    o.placed[k] = k === 'remember' || !!(raw.placed && raw.placed[k] === true);
    if (raw.tried && raw.tried[k] === true) o.tried[k] = true;
    for (const s of STEPS[k]) {
      const l = raw.log && raw.log[s.id];
      if (Array.isArray(l)) o.log[s.id] = [whole(l[0], 0, 1e7, 0), /^[01]{0,10}$/.test(l[1]) ? l[1] : ''];
    }
  }
  if (raw.tried && raw.tried.mix === true) o.tried.mix = true;
  for (const [into, from, n] of [[o.facts, raw.facts, 2], [o.due, raw.due, 3]]) {
    if (!from || typeof from !== 'object') continue;
    for (const id of Object.keys(from)) if (KNOWN.has(id) && Array.isArray(from[id])) into[id] = range(0, n - 1, (i) => whole(from[id][i], 0, 1e7, 0));
  }
  return o;
}

/* --------------------------------------------------------------- questions */

const NEAR = [1, -1, 2, -2, 10, -10, 3, -3, 4, -4, 5, -5, 6, -6, 7, 8, 9, 11];
const NO_LOOK = (a, b) => flip(+a) === +b && +a !== +b;      // 12 and 21, which are the same to somebody in a hurry

export function makeLearn({ storage = null, seed = 1, now = () => 0 } = {}) {
  let s = (seed >>> 0) || 1;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const mix = (a) => { const o = [...a]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };

  let data = blank();
  try { data = tidy(JSON.parse((storage && storage.getItem(LEARN_KEY)) || 'null')); } catch { /* private mode, or rubbish: start new */ }
  const keep = () => { data.at = now(); try { if (storage) storage.setItem(LEARN_KEY, JSON.stringify(data)); } catch { /* it will do without */ } };
  const today = () => { const t = new Date(now()); return Math.floor((now() - t.getTimezoneOffset() * 60000) / 86400000); };

  /* ------------------------------------------------------ making a question */
  /** Numbers to lie about beside the right ones: near them, so that one has to think; never one that would do too. */
  function others(want, n, ok, lo, hi, spread = NEAR) {
    const o = [], all = new Set(want.map(Number));
    const fine = (v) => v >= lo && v <= hi && !all.has(v) && ok(v) && ![...all].some((w) => NO_LOOK(w, v));
    const from = mix(want.map(Number));
    for (const d of [...mix(spread.slice(0, 6)), ...mix(spread.slice(6)), ...range(12, 99), ...range(12, 99, (i) => -i)]) for (const w of from) {
      if (o.length >= n) return o.map(String);
      const v = w + d;
      if (fine(v)) { all.add(v); o.push(v); break; }
    }
    return o.map(String);
  }
  const LETTERS = 'abcdefghiklmnoprstuvwy'.split('');
  function letters(want, n, near) {
    const o = [];
    for (const c of mix(near ? [...TEAMS, ...LETTERS] : LETTERS)) {
      if (o.length >= n) break;
      if (!want.some((w) => alike(w, c)) && !o.some((w) => alike(w, c))) o.push(c);
    }
    return o;
  }

  /**
   * One question, with what lies about for it. `want` is what has to be taken, in
   * that order; a "sum" takes whatever adds up; an "any" takes any of `want`.
   */
  function question(id) {
    const home = homeOf(id), [what, a, b] = split(id), A = +a, B = +b;
    const q = { id, what, kind: home.kind, step: home.i, way: 'row', title: '', want: [], got: [], more: [], misses: 0, hint: 0, total: 0, need: 0, done: false, first: !data.facts[id] };
    if (what === 'count') { q.title = 'What comes next?'; q.from = A; q.want = range(A + 1, A + 3, String); q.more = others(q.want, 2, (v) => v !== A, 1, 10); }
    else if (what === 'by') { q.title = `Count by ${a}s`; q.from = B; q.want = range(1, 3, (i) => String(B + i * A)); q.more = others(q.want, 3, (v) => v > B || v % A !== 0, 1, 100); }
    else if (what === 'more') { q.title = 'Which is more?'; q.want = [String(B)]; q.more = [String(A)]; }
    else if (what === 'add') { q.title = `${a} + ${b} = ?`; q.want = [String(A + B)]; q.more = others(q.want, 4, (v) => v > Math.max(A, B), 1, 24); }
    else if (what === 'take') { q.title = `${a} \u2212 ${b} = ?`; q.want = [String(A - B)]; q.more = others(q.want, 4, () => true, 1, 20); }
    else if (what === 'times') {
      q.title = `${a} \u00d7 ${b} = ?`; q.want = [String(A * B)];
      q.more = others(q.want, 4, (v) => v > 1, 2, 110, [A, -A, B, -B, 1, -1, A + B - A * B, 2, -2, 10, -10, 3, -3]);
    } else if (what === 'only') {
      // Three of them, past the ones on the card, and nothing that only has the digit in it.
      q.title = `Find the ${a}s`; q.way = 'any'; q.from = A;
      const lo = B, all = range(lo, lo + 5).map((k) => k * A);
      q.want = []; for (const v of mix(all)) if (q.want.length < 3 && !q.want.some((w) => NO_LOOK(w, v))) q.want.push(String(v));
      q.need = 3;
      q.more = others(q.want, 3, (v) => v % A !== 0 && !String(v).includes(a), 1, 100);
    } else if (what === 'make') {
      q.title = `Make ${a}`; q.way = 'sum'; q.goal = A; q.total = B; q.start = B;
      q.more = pile(A, B, A === 5 ? 5 : 6);
    } else if (what === 'miss') {
      q.title = 'Find the letter'; q.word = a; q.hole = B; q.want = [a[B]];
      // Nothing else that would make a word, or the picture would have to settle it.
      const taken = WORDS.filter((w) => w.length === a.length && w !== a && [...w].every((c, i) => i === B || c === a[i])).map((w) => w[B]);
      const rude = LETTERS.filter((c) => !seemly([...a].map((x, i) => (i === B ? c : x))));
      q.more = letters([...q.want, ...taken, ...rude], 3).slice(0, 3);
    } else if (what === 'spell') { q.title = 'Spell it'; q.word = a; q.want = pieces(a); q.more = letters(q.want, q.want.length < 5 ? 3 : 2, q.want.some((p) => p.length > 1)); }
    else if (what === 'mem') { q.title = 'Find them'; const all = mix(SHAPE_NAMES); q.want = all.slice(0, A); q.more = all.slice(A, A + (A < 5 ? 3 : 2)); }
    if (!q.need) q.need = q.want.length;
    // On a small screen there is room for fewer; but always some that do not fit.
    q.more = q.more.slice(0, q.way === 'sum' ? Math.max(4, most) : Math.max(1, most - q.want.length));
    q.field = row([...q.want, ...q.more]);
    return q;
  }
  /** Any order, but not one that reads as something nobody wants to read out to a child. */
  function row(list) { let o = mix(list); for (let i = 0; i < 30 && !seemly(o); i++) o = mix(list); return o; }

  /** Numbers that lie about for a sum: some that fit, and some that are too much. */
  function pile(goal, total, n) {
    const left = goal - total, o = [];
    if (total) { o.push(left); const k = 1 + Math.floor(rnd() * Math.max(1, left - 1)); if (left > 1) o.push(k); }
    else { const k = goal === 5 ? pick([2, 3]) : pick([6, 7, 4, 3]); o.push(k, goal - k); if (goal === 10) { o.push(2, 5); } else o.push(1); }
    for (const v of mix(range(1, goal - 1))) { if (o.length >= n) break; if (!o.includes(v)) o.push(v); }
    return o.slice(0, n).map(String);
  }
  /** Can what is left be made out of what lies about? */
  function reaches(field, left) {
    const can = new Set([0]);
    for (const f of field) for (const c of [...can]) if (c + +f <= left) can.add(c + +f);
    return can.has(left);
  }

  /* ---------------------------------------------------------- what is asked */
  const recent = (kind) => { const l = STEPS[kind].map((st) => data.log[st.id]).filter(Boolean).map((x) => x[1]).join(''); return l; };
  let form = {}, streak = {}, slips = {};                    // since the step last moved
  const fresh = (kind) => { streak[kind] = 0; slips[kind] = 0; };
  for (const k of KINDS) { form[k] = []; fresh(k); }

  const known = (id) => { const f = data.facts[id]; return f ? (f[1] + 1) / (f[0] + 2) : 0.5; };
  /** Something from a step: those never asked come in a few at a time, and what goes badly comes oftener. */
  function from(kind, i, not, easy) {
    const st = STEPS[kind][i], seen = st.pool.filter((id) => data.facts[id]).length, some = st.pool.slice(0, Math.max(6, seen + 3));
    // What was missed has a time of its own to come back, and does not turn up before that.
    const list = [some.filter((id) => !not.has(id) && !data.due[id]), some.filter((id) => !not.has(id)), some].find((l) => l.length);
    const score = (id) => (easy ? known(id) : 1.15 - known(id)) + (data.facts[id] ? 0 : easy ? 0 : 0.25);
    let sum = 0; const w = list.map((id) => { const v = Math.max(0.02, score(id)) ** 2; sum += v; return v; });
    let r = rnd() * sum;
    for (let j = 0; j < list.length; j++) { r -= w[j]; if (r <= 0) return list[j]; }
    return list[list.length - 1];
  }
  const easier = (kind, i, not) => from(kind, Math.max(0, i - 1 - Math.floor(rnd() * 2)), not, true);
  function owed(kind, round) {
    return Object.keys(data.due).filter((id) => homeOf(id).kind === kind && (data.due[id][0] < AGAIN.length ? data.due[id][1] <= round : data.due[id][2] <= today())).sort(by((id) => data.due[id][1]));
  }

  let choice = 'numbers', turn = 0, R = null, most = MOST_SIGNS;

  /** Begins one of the four. Mix takes them in turn. */
  function start(what) { choice = CHOICES.includes(what) ? what : 'numbers'; turn = 0; R = null; }

  /** The next round: a handful of questions of one kind. */
  function nextRound() {
    const kind = choice === 'mix' ? KINDS[turn++ % 3] : choice;
    R = { kind, mode: choice, step: data.step[kind], placing: !data.placed[kind], ids: [], asked: 0, q: null, missed: 0, caught: 0, clean: 0, brave: [], over: false, rung: 0 };
    if (R.placing) { R.ids = [LADDER[kind][0][1]]; return R; }
    const i = R.step, n = STEPS[kind][i].n, not = new Set();
    // First whatever is due to come back, but never a whole round of it.
    const f = form[kind], share = f.length ? f.reduce((a, b) => a + b, 0) / f.length : 0.8;
    for (const id of owed(kind, data.rounds + 1).slice(0, share < 0.8 ? 1 : Math.max(1, n - 2))) { R.ids.push(id); not.add(id); }
    while (R.ids.length < n) {
      // About four out of five should go right. Below that, more of what is known.
      const ease = i > 0 && rnd() < Math.max(0, Math.min(EASE[2], (EASE[0] - share) * EASE[1]));
      const id = ease ? easier(kind, i, not) : from(kind, i, not, false);
      R.ids.push(id); not.add(id);
    }
    R.ids = mix(R.ids);
    return R;
  }

  /** The next question of this round, or null when there are none left. */
  function ask() {
    if (!R || R.over) return null;
    if (R.asked >= R.ids.length) { R.q = null; return null; }
    let id = R.ids[R.asked++];
    // Two of them have gone by: the rest of the round is something nicer. Nobody is told.
    if (!R.placing && slips[R.kind] >= 2 && R.step > 0 && homeOf(id).i === R.step && !data.due[id]) id = easier(R.kind, R.step, new Set(R.ids));
    R.q = question(id);
    // Where you start is found out by what you know, so nothing is there to be copied yet.
    if (R.placing) R.q.first = false;
    return R.q;
  }

  const logged = (q, right) => {
    const id = STEPS[q.kind][q.step].id, l = data.log[id] || [0, ''];
    data.log[id] = [l[0] + 1, (l[1] + (right ? '1' : '0')).slice(-10)];
    const f = data.facts[q.id] || [0, 0];
    data.facts[q.id] = [f[0] + 1, f[1] + (right ? 1 : 0)];
    form[q.kind].push(right ? 1 : 0); if (form[q.kind].length > 12) form[q.kind].shift();
  };
  /** When something is asked again. Three dots to remember have nothing in them to learn by heart. */
  function schedule(q, right) {
    if (q.what === 'mem') return;
    const d = data.due[q.id], here = data.rounds + 1;
    if (!right) data.due[q.id] = [0, here + AGAIN[0], 0];
    else if (d) {
      if (d[0] >= AGAIN.length) delete data.due[q.id];
      else if (d[1] <= here) { const k = d[0] + 1; data.due[q.id] = k < AGAIN.length ? [k, here + AGAIN[k], 0] : [k, here, today() + 1]; }
    }
  }

  function finish(q) {
    q.done = true;
    const right = q.misses === 0;
    logged(q, right); schedule(q, right);
    if (right) R.clean++;
    if (R.placing) {
      // Up the ladder for as long as it goes right, and start one rung below where it did not.
      const L = LADDER[q.kind];
      if (right && R.rung + 1 < L.length) { R.rung++; R.ids.push(L[R.rung][1]); } else {
        data.step[q.kind] = right ? L[R.rung][0] : R.rung ? L[R.rung - 1][0] : 0;
        data.placed[q.kind] = true; R.placing = false; R.placedNow = true;
        fresh(q.kind);
      }
      return;
    }
    if (q.step !== R.step) return;                           // what came back, or was put in to be easy, moves nothing
    if (right) { streak[q.kind]++; } else { streak[q.kind] = 0; slips[q.kind]++; }
  }

  /**
   * A sign was taken. Says what came of it:
   *   ok      it was wanted
   *   done    that was the last of this question
   *   say     a few words for the card, or ''
   *   add     signs to put down, drop  signs to take away
   * and when it was not wanted it goes back to lie there, and the field is as it was.
   */
  function take(sign) {
    const q = R && R.q;
    if (!q || q.done) return { ok: false, done: false, say: '', add: [], drop: [] };
    const at = q.field.indexOf(sign), out = { ok: false, done: false, say: '', add: [], drop: [] };
    if (at < 0) return out;
    if (q.way === 'sum') {
      const t = q.total + +sign;
      if (t <= q.goal) {
        out.ok = true; q.total = t; q.got.push(sign); q.field.splice(at, 1);
        if (t === q.goal) out.done = true;
        else if (!reaches(q.field, q.goal - t)) { const v = String(q.goal - t); q.field.push(v); out.add.push(v); }
      } else { out.say = `That is ${t}`; out.sum = t; }
    } else if (q.way === 'any') {
      if (q.want.includes(sign)) { out.ok = true; q.got.push(sign); q.field.splice(at, 1); out.done = q.got.length >= q.need; }
    } else if (q.want[q.got.length] === sign) { out.ok = true; q.got.push(sign); q.field.splice(at, 1); out.done = q.got.length === q.need; }
    if (out.ok) {
      // Once a round for each, or running into everything would be the bravest way to play.
      if (q.misses) brave('again');
      if (R.freed) { R.freed = false; brave('caught'); }
      if (out.done) {
        finish(q);
        // For the dinner table: the hardest thing of today that went well.
        if (!told || (!q.misses && q.step >= told.step) || told.kind !== q.kind) told = q;
      }
      // With all the help there is, only the next one lies there.
      else if (q.way === 'row' && !q.field.includes(q.want[q.got.length])) { q.field.push(q.want[q.got.length]); out.add.push(q.want[q.got.length]); }
      return out;
    }
    q.misses++; R.missed++;
    q.hint = Math.min(3, q.hint + 1);
    if (!out.say) out.say = q.what === 'mem' ? 'Look again' : q.kind === 'numbers' ? `That is ${sign}` : `That is \u201c${sign}\u201d`;
    // From the second time on there is less to choose from, and in the end only what fits.
    if (q.hint >= 2) for (const f of [...q.field]) {
      if (useful(q, f) || (q.hint === 2 && out.drop.length)) continue;
      q.field.splice(q.field.indexOf(f), 1); out.drop.push(f);
    }
    if (q.way === 'sum' && !reaches(q.field, q.goal - q.total)) { const v = String(q.goal - q.total); q.field.push(v); out.add.push(v); }
    return out;
  }
  function useful(q, f) {
    if (q.way === 'sum') return +f <= q.goal - q.total;
    if (q.way === 'any') return q.want.includes(f);
    if (q.hint >= 3) return f === q.want[q.got.length];
    const left = q.want.slice(q.got.length), lying = q.field.filter((x) => x === f).length;
    return left.filter((x) => x === f).length >= lying && left.includes(f);
  }
  /** What would be right to take next, for the help on the card and for whoever tests this. */
  function fits(q = R && R.q) {
    if (!q || q.done) return [];
    if (q.way === 'sum') return q.field.filter((f) => +f <= q.goal - q.total && reaches(q.field.filter((x, i) => i !== q.field.indexOf(f)), q.goal - q.total - +f));
    if (q.way === 'any') return q.field.filter((f) => q.want.includes(f));
    return [q.want[q.got.length]];
  }

  function brave(why) { if (!R.brave.includes(why)) R.brave.push(why); }
  /** He had you, and you got away. Going on after that is brave. */
  function caught() { if (R) { R.caught++; R.freed = true; } }

  const TRIED = ['You kept trying!', 'You kept going!', 'You tried again!'];
  const FOUND = ['You worked hard!', 'You worked it out!', 'You thought hard!', 'You looked with care!'];
  /** The end of a round: what to say about it, and what it was worth in bravery. */
  function endRound() {
    if (!R || R.over) return null;
    R.over = true;
    data.rounds++;
    const k = R.kind, kinds = R.mode === 'mix' ? [k, 'mix'] : [k], last = STEPS[k].length - 1;
    const first = kinds.find((x) => !data.tried[x]);
    if (first) R.brave.push('new');
    for (const x of kinds) data.tried[x] = true;
    if (!R.placedNow) {
      if (R.step > data.top[k]) { if (data.top[k] >= 0 && !first) R.brave.push('harder'); data.top[k] = R.step; }
      if (streak[k] >= 3) { if (data.step[k] < last) data.step[k]++; fresh(k); } else if (slips[k] >= 2) { if (data.step[k] > 0) data.step[k]--; fresh(k); }
    } else data.top[k] = Math.max(data.top[k], data.step[k] - 1);
    data.brave += R.brave.length;
    keep();
    return { line: R.caught ? 'You got away!' : R.missed ? pick(TRIED) : pick(FOUND), brave: [...R.brave], total: data.brave, kind: k };
  }

  /* ------------------------------------------------------------- the break */
  const REST = 1800e3;                                       // half an hour away from it is a break, too
  if (now() - data.at > REST) data.played = 0;
  let lastOne = false, told = null;
  function tick(dt) { if (now() - data.at > REST && data.at) data.played = 0; data.played += dt; data.at = now(); }
  const breakDue = () => lastOne || (data.minutes > 0 && data.played >= data.minutes * 60);
  /** One more round, once. */
  function oneMore() { if (lastOne) return false; lastOne = true; return true; }
  function rested() { data.played = 0; lastOne = false; told = null; keep(); }

  /** Something to ask at the table, made out of what was practised. Four short words at most. */
  function dinner() {
    const q = R && R.q ? R.q : told, id = q ? q.id : 'make:10:6', [what, a, b] = split(id);
    const A = +a, B = +b;
    if (what === 'make') return B ? { ask: `${b} + ? = ${a}` } : { ask: `? + ? = ${a}` };
    if (what === 'add') return { ask: `${a} + ${b} = ?` };
    if (what === 'take') return { ask: `${a} \u2212 ${b} = ?` };
    if (what === 'times') return { ask: `${a} \u00d7 ${b} = ?` };
    if (what === 'more') return { ask: `More: ${a} or ${b}?` };
    if (what === 'count') return { ask: `Count on from ${a === '0' ? 1 : A}` };
    if (what === 'by' || what === 'only') return { ask: `Count by ${a}s!` };
    if (what === 'miss' || what === 'spell') return { ask: 'Spell this:', word: a };
    return { ask: 'What did you find?', shapes: q.want };
  }

  /* ----------------------------------------------------------- for parents */
  function report() {
    const o = [];
    for (const kind of KINDS) STEPS[kind].forEach((st, i) => {
      const l = data.log[st.id], n = l ? l[0] : 0, last = l ? l[1] : '', good = [...last].filter((c) => c === '1').length;
      o.push({ kind, id: st.id, name: st.name, asked: n, good, of: last.length, now: i === data.step[kind] && data.placed[kind], how: n === 0 ? 'new' : last.length >= 8 && good / last.length >= 0.85 ? 'sure' : 'getting there' });
    });
    return o;
  }
  function startOver() { const m = data.minutes; data = blank(); data.minutes = m; for (const k of KINDS) { form[k] = []; fresh(k); } R = null; lastOne = false; keep(); }

  return {
    get data() { return data; }, get round() { return R; }, get choice() { return choice; },
    start, nextRound, ask, take, fits, caught, endRound, question, recent, row,
    tick, breakDue, oneMore, rested, get isLast() { return lastOne; },
    dinner, report, startOver, keep,
    /** How many signs there is room for beside each other. */
    set most(n) { most = Math.max(4, Math.min(MOST_SIGNS, n)); },
    setMinutes(m) { if (MINUTES.includes(m)) { data.minutes = m; keep(); } },
    /** For the suite: what is waiting to come back. */
    owed, rnd,
  };
}

export { mirrored };
