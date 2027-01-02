import { mirrored, seemly } from '../learn/words.js';
import { STEPS, GRADES, startOf, pose, middle, factOf, sayOf, hintOf, dinnerOf } from '../learn/steps.js';
import { dressOf, roomFor } from '../learn/stones.js';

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
 * A QUESTION is a line of text, "add:38:27" or "spell:ship", because a line of
 * text can be kept, counted and asked again next week. What there is to ask, grade
 * by grade, and what every line of it means, is in learn/steps.js.
 */

export const LEARN_KEY = 'emeem.learn';
/** 2: the steps are those of grades 2 to 5. What was counted in the steps before that is let go. */
export const LEARN_VERSION = 2;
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
const by = (f) => (a, b) => f(a) - f(b);
export { STEPS, GRADES, startOf, factOf, sayOf, hintOf };

/* ---------------------------------------------------------------- the kept */

const blank = () => ({
  v: LEARN_VERSION,
  rounds: 0,                 // how many were ever finished: what "after five rounds" is counted in
  brave: 0,
  minutes: 20,
  played: 0, at: 0,          // seconds since the last break, and when that was written down
  grade: 2,                  // where it begins, chosen on the Learn screen
  step: { numbers: 0, words: 0, remember: 0 },
  top: { numbers: -1, words: -1, remember: -1 },
  tried: {},                 // kinds of round that were ever finished
  rule: false,               // has been shown once that exactly in the middle goes up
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
  if (!raw || typeof raw !== 'object' || !(raw.v === 1 || raw.v === LEARN_VERSION)) return o;
  o.rounds = whole(raw.rounds, 0, 1e7, 0); o.brave = whole(raw.brave, 0, 1e7, 0);
  o.minutes = MINUTES.includes(raw.minutes) ? raw.minutes : 20;
  o.played = whole(raw.played, 0, 86400, 0); o.at = whole(raw.at, 0, 1e15, 0);
  // From before the grades: how long and how bravely somebody has played is his. The steps were others.
  if (raw.v === 1) return o;
  o.grade = GRADES.includes(raw.grade) ? raw.grade : 2; o.rule = raw.rule === true;
  for (const k of KINDS) {
    const last = STEPS[k].length - 1;
    o.step[k] = whole(raw.step && raw.step[k], 0, last, 0);
    o.top[k] = whole(raw.top && raw.top[k], -1, last, -1);
    if (raw.tried && raw.tried[k] === true) o.tried[k] = true;
    for (const s of STEPS[k]) {
      const l = raw.log && raw.log[s.id];
      if (Array.isArray(l)) o.log[s.id] = [whole(l[0], 0, 1e7, 0), /^[01]{0,10}$/.test(l[1]) ? String(l[1]) : ''];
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
  const D = { rnd, mix };
  /**
   * One question, with what lies about for it. `want` is what has to be taken, in
   * that order; a "sum" takes whatever adds up; an "any" takes any of `want`.
   */
  function question(id) {
    const home = homeOf(id), q = Object.assign(pose(id, D), { kind: home.kind, step: home.i, got: [], misses: 0, hint: 0, done: false, first: !data.facts[id], think: STEPS[home.kind][home.i].think });
    // Nobody has to guess what the rule is for a number that ends exactly in the middle.
    q.rule = middle(id) && !data.rule;
    // All of one question stand on one sort of stone, and on a small screen there is room for fewer.
    const all = [...q.want, ...q.more]; q.dress = dressOf(all);
    // Five or six pictures in their order are enough to do without one that does not belong, rather than half hide another.
    const least = q.way === 'sum' ? 4 : q.want.length + Math.min(q.more.length, q.want.length > 4 ? 0 : q.want.length > 1 ? 1 : 2);
    while (all.length > least && (all.length > MOST_SIGNS || roomFor(all, q.dress) > room)) all.pop();
    q.more = all.slice(q.want.length);
    // Lying there in the very order they are wanted in, there would be nothing to put in order.
    for (let i = 0; i < 9; i++) { q.field = row(all); if (q.way !== 'row' || q.want.length < 3 || q.field.filter((f) => q.want.includes(f)).join() !== q.want.join()) break; }
    return q;
  }
  /** Any order, but not one that reads as something nobody wants to read out to a child. */
  function row(list) { let o = mix(list); for (let i = 0; i < 30 && o.every((x) => x.length < 4) && !seemly(o); i++) o = mix(list); return o; }

  /** Can what is left be made out of what lies about? */
  function reaches(field, left) {
    const can = new Set([0]);
    for (const f of field) for (const c of [...can]) if (c + +f <= left) can.add(c + +f);
    return can.has(left);
  }

  /* ---------------------------------------------------------- what is asked */
  const recent = (kind) => { const l = STEPS[kind].map((st) => data.log[st.id]).filter(Boolean).map((x) => x[1]).join(''); return l; };
  let form = {}, streak = {}, slips = {}, part = {};         // since the step last moved
  const fresh = (kind) => { streak[kind] = 0; slips[kind] = 0; part[kind] = 0; };
  for (const k of KINDS) { form[k] = []; fresh(k); }

  const known = (id) => { const f = data.facts[id]; return f ? (f[1] + 1) / (f[0] + 2) : 0.5; };
  /** Something from a step: those never asked come in a few at a time, and what goes badly comes oftener. */
  function from(kind, i, not, easy, third = -1) {
    const all = STEPS[kind][i].pool, n = all.length, pool = third < 0 || n < 18 ? all : all.slice(Math.floor(n * third / 3), Math.floor(n * (third + 1) / 3)), seen = pool.filter((id) => data.facts[id]).length, some = third > 0 ? pool : pool.slice(0, Math.max(6, seen + 3));
    // What was missed has a time of its own to come back, and does not turn up before that.
    const list = [some.filter((id) => !not.has(id) && !data.due[id]), some.filter((id) => !not.has(id)), some].find((l) => l.length);
    const score = (id) => (easy ? known(id) : 1.15 - known(id)) + (data.facts[id] ? 0 : easy ? 0 : 0.25);
    let sum = 0; const w = list.map((id) => { const v = Math.max(0.02, score(id)) ** 2; sum += v; return v; });
    let r = rnd() * sum;
    for (let j = 0; j < list.length; j++) { r -= w[j]; if (r <= 0) return list[j]; }
    return list[list.length - 1];
  }
  const easier = (kind, i, not) => from(kind, Math.max(0, i - 1 - Math.floor(rnd() * 2)), not, true);
  /** What is due to come back. What is far above the grade that was chosen waits until it is reached again. */
  function owed(kind, round) {
    return Object.keys(data.due).filter((id) => homeOf(id).kind === kind && (data.due[id][0] < AGAIN.length ? data.due[id][1] <= round : data.due[id][2] <= today()) && homeOf(id).i <= data.step[kind] + 1).sort(by((id) => data.due[id][0] * 1e7 - data.due[id][1]));   // the first time it comes back matters most, and the newest of those
  }

  let choice = 'numbers', turn = 0, R = null, room = 9;

  /** Begins one of the four. Mix takes them in turn. */
  function start(what) { choice = CHOICES.includes(what) ? what : 'numbers'; turn = 0; R = null; }

  /** The next round: a handful of questions of one kind. */
  function nextRound() {
    const kind = choice === 'mix' ? KINDS[turn++ % 3] : choice;
    R = { kind, mode: choice, step: data.step[kind], ids: [], asked: 0, q: null, missed: 0, caught: 0, clean: 0, brave: [], over: false };
    const i = R.step, n = STEPS[kind][i].n, not = new Set(), end = STEPS[kind].length - 1, rise = [];
    // Three in a row go up, so of any three one is out of each third of the step: with a ten to carry, too, and the clock to five minutes.
    // Past the last step there is nothing, so there it is everything of that grade.
    const where = () => { const a = startOf(kind, STEPS[kind][end].grade); return i < end ? i : a + Math.floor(rnd() * (end - a + 1)); };
    // First whatever is due to come back, but never a whole round of it.
    const f = form[kind], share = f.length ? f.reduce((a, b) => a + b, 0) / f.length : 0.8;
    for (const id of owed(kind, data.rounds + 1).slice(0, share < 0.8 ? 1 : Math.max(1, n - 2))) { R.ids.push(id); not.add(id); }
    while (R.ids.length < n) {
      // About four out of five should go right. Below that, more of what is known.
      const ease = i > 0 && rnd() < Math.max(0, Math.min(EASE[2], (EASE[0] - share) * EASE[1]));
      const id = ease ? easier(kind, i, not) : from(kind, where(), not, false, part[kind]++ % 3);
      R.ids.push(id); not.add(id); if (!ease) rise.push(id);
    }
    let k = 0; R.ids = mix(R.ids).map((id) => (rise.includes(id) ? rise[k++] ?? id : id));
    return R;
  }

  /** The next question of this round, or null when there are none left. */
  function ask() {
    if (!R || R.over) return null;
    if (R.asked >= R.ids.length) { R.q = null; return null; }
    let id = R.ids[R.asked++];
    // Two of them have gone by: the rest of the round is something nicer. Nobody is told.
    if (slips[R.kind] >= 2 && R.step > 0 && homeOf(id).i === R.step && !data.due[id]) id = easier(R.kind, R.step, new Set(R.ids));
    R.q = question(id);
    return R.q;
  }

  const logged = (q, right) => {
    const id = STEPS[q.kind][q.step].id, l = data.log[id] || [0, ''];
    data.log[id] = [l[0] + 1, (l[1] + (right ? '1' : '0')).slice(-10)];
    const f = data.facts[q.id] || [0, 0];
    data.facts[q.id] = [f[0] + 1, f[1] + (right ? 1 : 0)];
    form[q.kind].push(right ? 1 : 0); if (form[q.kind].length > 12) form[q.kind].shift();
  };
  /** When something is asked again. Things to remember for a moment have nothing in them to learn by heart. */
  function schedule(q, right) {
    if (q.kind === 'remember') return;
    const d = data.due[q.id], here = data.rounds + 1;
    if (!right) data.due[q.id] = [0, here + AGAIN[0], 0];
    else if (d) {
      if (d[0] >= AGAIN.length) delete data.due[q.id];
      else if (d[1] <= here) { const k = d[0] + 1; data.due[q.id] = k < AGAIN.length ? [k, here + AGAIN[k], 0] : [k, here, today() + 1]; }
    }
  }

  function finish(q) {
    q.done = true;
    // Whoever waited until he came, and then saw the pictures once more, did find them. But more of them would be too many.
    const right = q.misses === 0, alone = right && !q.seen;
    logged(q, right); schedule(q, right);
    if (right) R.clean++;
    if (q.rule) data.rule = true;
    // What was put in to be easy and was missed all the same says it loudest: this is too high up. What came back, or went right down there, moves nothing.
    if (q.step !== R.step) { if (!alone && q.step < R.step && q.first) slips[q.kind]++; return; }
    if (alone) { streak[q.kind]++; } else { streak[q.kind] = 0; slips[q.kind]++; }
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
    if (!out.say) out.say = sayOf(q, sign);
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
  /**
   * They come up again where there is less room than before: without one or two that are not
   * wanted, and of a row that is, the last ones wait until it is their turn (see take()).
   * Never fewer than three, and `keep` stays.
   */
  function fewer(q, width, keep) {
    for (const f of [...q.more.filter((x) => !useful(q, x)), ...(q.way === 'row' ? q.want.slice(q.got.length + 1) : [])].reverse().sort(by((x) => q.want.includes(x)))) {
      if (q.field.length <= 3 || roomFor(q.field, q.dress) <= width) return;
      if (f !== keep && f !== q.want[q.got.length] && q.field.includes(f)) q.field.splice(q.field.indexOf(f), 1);
    }
  }
  /** What would be right to take next, for the help on the card and for whoever tests this. */
  function fits(q = R && R.q) {
    if (!q || q.done) return [];
    if (q.way === 'sum') return q.field.filter((f) => +f <= q.goal - q.total && reaches(q.field.filter((x, i) => i !== q.field.indexOf(f)), q.goal - q.total - +f));
    if (q.way === 'any') return q.field.filter((f) => q.want.includes(f));
    return [q.want[q.got.length]];
  }

  function brave(why) { if (!R.brave.includes(why)) R.brave.push(why); }
  /** He had you, and you got away. Going on after that is brave. And whoever stands there and does not know it gets the first help, which is not a miss. */
  function caught() { if (!R) return; R.caught++; R.freed = true; const q = R.q; if (q && !q.done) { q.hint = Math.max(q.hint, 1); q.seen = !!q.look; } }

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
    if (R.step > data.top[k]) { if (data.top[k] >= 0 && !first) R.brave.push('harder'); data.top[k] = R.step; }
    // The grade is where it begins. From there it goes by what is known, over its edge as well, and never below the first step.
    if (streak[k] >= 3) { if (data.step[k] < last) data.step[k]++; fresh(k); } else if (slips[k] >= 2) { if (data.step[k] > 0) data.step[k]--; fresh(k); }
    data.brave += R.brave.length;
    keep();
    return { line: R.caught ? 'You got away!' : R.missed ? pick(TRIED) : pick(FOUND), brave: [...R.brave], total: data.brave, kind: k };
  }

  /* ------------------------------------------------------------- the break */
  const REST = 1800e3;                                       // half an hour away from it is a break, too
  if (now() - data.at > REST) data.played = 0;
  let lastOne = false, told = null;
  function tick(dt) { if (now() - data.at > REST && data.at) { data.played = 0; lastOne = false; } data.played += dt; data.at = now(); }
  const breakDue = () => lastOne || (data.minutes > 0 && data.played >= data.minutes * 60);
  /** One more round, once. */
  function oneMore() { if (lastOne) return false; lastOne = true; return true; }
  function rested() { data.played = 0; lastOne = false; told = null; keep(); }

  /** Something to ask at the table, made out of what was practised. */
  function dinner() {
    const q = R && R.q ? R.q : told;
    return q ? dinnerOf(q) : { ask: '35 + ? = 100' };
  }

  /* ------------------------------------------------------------- the grade */
  /** Another grade: all three begin at the first step of it. What was learnt stays. */
  let stood = {};                                            // where each grade was left, for a finger that only tried the others
  function setGrade(g) {
    if (!GRADES.includes(g) || g === data.grade) return false;
    stood[data.grade] = { ...data.step }; data.grade = g;
    for (const k of KINDS) { data.step[k] = stood[g] ? stood[g][k] : startOf(k, g); form[k] = []; fresh(k); }
    R = null; keep();
    return true;
  }

  /* ----------------------------------------------------------- for parents */
  function report() {
    const o = [];
    for (const kind of KINDS) STEPS[kind].forEach((st, i) => {
      const l = data.log[st.id], n = l ? l[0] : 0, last = l ? l[1] : '', good = [...last].filter((c) => c === '1').length;
      o.push({ kind, grade: st.grade, id: st.id, name: st.name, asked: n, good, of: last.length, now: i === data.step[kind], how: n === 0 ? 'new' : last.length >= 8 && good / last.length >= 0.85 ? 'sure' : 'getting there' });
    });
    return o;
  }
  function startOver() { stood = {}; const m = data.minutes, g = data.grade; data = blank(); data.minutes = m; data.grade = g; for (const k of KINDS) { data.step[k] = startOf(k, g); form[k] = []; fresh(k); } R = null; lastOne = false; keep(); }

  return {
    get data() { return data; }, get round() { return R; }, get choice() { return choice; },
    start, nextRound, ask, take, fits, fewer, caught, endRound, question, recent, row,
    tick, breakDue, oneMore, rested, get isLast() { return lastOne; },
    dinner, report, startOver, keep,
    /** How much of the picture there is for the stones to stand in, side by side, as the camera sees it. */
    set room(w) { room = w; }, setGrade,
    setMinutes(m) { if (MINUTES.includes(m)) { data.minutes = m; keep(); } },
    /** For the suite: what is waiting to come back. */
    owed, rnd,
  };
}

export { mirrored };
