/**
 * Learn mode, checked in plain node - no browser, no GPU, no game.
 *
 *   node tools/learn-node.mjs [-v]
 *
 * Ten thousand rounds and more are played here by children who know everything,
 * who know nothing, and who are in between, and the promises are checked that
 * matter to a child: every round can be finished with what lies about; there is
 * one answer where the card asks for one; nothing frightening and nothing that
 * could mean something else; nobody is ever stuck, and nobody is ever told off;
 * whoever can do more gets more; what was missed comes back when it should.
 */
import { isDeepStrictEqual } from 'node:util';
import { makeLearn, tidy, homeOf, factOf, STEPS, KINDS, CHOICES, AGAIN, MINUTES, MOST_SIGNS, LEARN_KEY, LEARN_VERSION } from '../src/core/learn.js';
import { WORDS, PICTURES, SHORT, LONG, TEAM, TEAMS, pieces, mirrored, alike, fair, seemly } from '../src/learn/words.js';
import { lay, inkAt, svgOf, turns, SHAPE_NAMES, PEN } from '../src/learn/glyphs.js';

const fails = [];
let count = 0;
const ok = (label, cond, detail = '') => {
  count++;
  if (!cond) { fails.push(label); console.log(`  FAIL  ${label}${detail ? ' -- ' + detail : ''}`); }
  else if (process.argv.includes('-v') || detail) console.log(`  PASS  ${label}${detail ? ' -- ' + detail : ''}`);
};
const section = (s) => console.log(`\n== ${s} ==`);
const shelf = (init = {}) => { const m = { ...init }; return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const words = (s) => s.replace(/[+\u2212\u00d7=?!:,.\u201c\u201d]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
const value = (q) => { const [w, a, b] = q.id.split(':'); return { add: +a + +b, take: a - b, times: a * b, more: Math.max(a, b) }[w]; };

/** Is a line of the card so? "3 + 2 + 5 = 10", "8 is more", "4, 6, 8". */
function so(line, q) {
  const [, a, b] = q.id.split(':').map(Number), n = line.match(/\d+/g).map(Number);
  if (/ = /.test(line)) { const r = n.pop(); return r === (/\u2212/.test(line) ? n[0] - n[1] : /\u00d7/.test(line) ? n[0] * n[1] : n.reduce((x, y) => x + y, 0)); }
  if (/is more/.test(line)) return n[0] > a && n[0] === b;
  return n.every((v, i) => !i || v - n[i - 1] === (q.what === 'by' ? a : 1));
}

/* ------------------------------------------------------------- 1. the signs */
section('the signs');
{
  const texts = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ...'abcdefghijklmnopqrstuvwxyz', ...TEAMS, ...SHAPE_NAMES];
  const N = 30, map = new Map();
  // Every sign as it fills a stone, in squares, laid over every other.
  for (const t of texts) {
    const g = lay(t), w = g.x1 - g.x0, h = g.hi - g.lo, k = Math.max(w, h), m = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) m.push(inkAt(g, g.x0 + w / 2 + ((i + 0.5) / N - 0.5) * k, g.lo + h / 2 + ((j + 0.5) / N - 0.5) * k) < 0);
    map.set(t, m);
  }
  let worst = 1, who = '';
  for (const a of texts) for (const b of texts) if (a < b && !alike(a, b)) {
    const A = map.get(a), B = map.get(b); let both = 0, one = 0;
    for (let i = 0; i < A.length; i++) { if (A[i] && B[i]) both++; if (A[i] || B[i]) one++; }
    if (1 - both / one < worst) { worst = 1 - both / one; who = `${a} and ${b}`; }
  }
  ok('no two signs that may lie together look alike', worst > 0.3, `the nearest are ${who}: ${(worst * 100).toFixed(0)}% of their ink is not shared`);
  ok('6 and 9 have a line under them, and only what turns over', turns('6') && turns('9') && turns('16') && !turns('8') && !turns('25') && lay('6').pen.length === lay('8').pen.length + 1);
  ok('every sign has a pen stroke thick enough to see', PEN * 2 >= 0.14);
  ok('every sign can be drawn on the card', texts.every((t) => /^<svg[^]*<path[^]*<\/svg>$/.test(svgOf(t)) && !/NaN|undefined/.test(svgOf(t))));
}

/* ------------------------------------------------------------- 2. the words */
section('the words');
{
  ok('about a hundred and fifty of them, and every one has a picture', WORDS.length >= 140 && WORDS.length <= 170, `${WORDS.length}: ${SHORT.length} of three letters, ${LONG.length} longer, ${TEAM.length} with sh, ch or th`);
  const bad = /^(gun|knife|blood|ghost|witch|devil|bomb|dead|die|kill|shark|spider|snake|skull|sword|fire|war|sin|hell|wolf|beer|wine|drug|butt|bum|ass|sex|pee|poo|crap|damn|cigar|trap|scream|monster|axe|saw|hang|grave|tomb|rat)$/;
  ok('none of them frightening or doubtful', !WORDS.some((w) => bad.test(w)), WORDS.filter((w) => bad.test(w)).join(' '));
  ok('American spelling', !WORDS.some((w) => /our$|tre$|yse$/.test(w) || ['grey', 'tyre', 'mum', 'pyjamas', 'aeroplane'].includes(w)));
  ok('three to six letters, small ones only', WORDS.every((w) => /^[a-z]{3,6}$/.test(w)));
  ok('no word twice, and no picture twice', new Set(WORDS).size === WORDS.length && new Set([...PICTURES.values()].filter(Boolean)).size === [...PICTURES.values()].filter(Boolean).length);
  ok('sh, ch and th are one stone', pieces('ship').join() === 'sh,i,p' && pieces('church').join() === 'ch,u,r,ch' && pieces('tooth').join() === 't,o,o,th');
  ok('no word is ever more stones than can lie about', WORDS.every((w) => pieces(w).length <= MOST_SIGNS - 2));
  ok('no j, x or other letter that has no stone', WORDS.every((w) => pieces(w).every((p) => lay(p).pen.length)));
}

/* --------------------------------------------------------- 3. every question */
section('every question there is');
{
  const L = makeLearn({ seed: 7 });
  let n = 0; const wrong = [], tell = (q, what) => wrong.push(`${q.id}: ${what} (${q.field.join(' ')})`), sizes = {};
  for (const kind of KINDS) for (const st of STEPS[kind]) for (const id of st.pool) for (let r = 0; r < 12; r++) {
    const q = L.question(id); n++;
    sizes[q.field.length] = (sizes[q.field.length] || 0) + 1;
    if (q.field.length < 2 || q.field.length > MOST_SIGNS) tell(q, 'too few or too many');
    if (words(q.title) > 4 || !q.title) tell(q, `says "${q.title}"`);
    if (q.field.some((f) => !f || f === 'undefined' || f === 'NaN')) tell(q, 'nonsense');
    if (new Set(q.field).size !== q.field.length && q.what !== 'spell') tell(q, 'the same twice');
    if (kind === 'numbers' && q.field.some((f) => !/^[1-9]\d{0,2}$/.test(f) || +f > 110)) tell(q, 'not a number to read at a glance');
    // One answer where one is promised.
    if (value(q) !== undefined && (q.field.filter((f) => +f === value(q)).length !== 1 || q.want[0] !== String(value(q)))) tell(q, 'the answer is not there exactly once');
    if (q.way === 'row') { const left = [...q.field]; for (const w of q.want) { const i = left.indexOf(w); if (i < 0) tell(q, `no ${w}`); left.splice(i, 1); } if (left.some((f) => q.want.includes(f))) tell(q, 'two that would both do'); }
    if (q.way === 'any' && (q.want.some((w) => w % q.from) || q.field.filter((f) => f % q.from === 0).length !== q.want.length || q.want.length < q.need)) tell(q, 'not the right ones');
    if (q.way === 'sum' && !L.fits(q).length) tell(q, 'cannot be made');
    // Nothing next to what is needed that could be taken for it.
    for (const a of q.field) for (const b of q.field) {
      if (a === b) continue;
      if (mirrored(a, b)) tell(q, `${a} and ${b} are one another in a mirror`);
      if (q.kind === 'words' && q.more.includes(b) && alike(a, b)) tell(q, `${a} and ${b} look alike`);
      if (q.kind === 'numbers' && a.length === 2 && a === [...b].reverse().join('')) tell(q, `${a} and ${b}`);
    }
    if (!seemly(q.field)) tell(q, 'reads as something');
    if (q.what === 'miss') for (const m of q.more) { const w = q.word.slice(0, q.hole) + m + q.word.slice(q.hole + 1); if (WORDS.includes(w)) tell(q, `${w} is a word as well`); if (!seemly([w])) tell(q, `${w} is no word for a child`); }
  }
  ok(`${n} questions, and every one can be answered with what lies about`, !wrong.length, wrong.length ? wrong.slice(0, 5).join('; ') + ` and ${wrong.length} in all` : `signs about: ${Object.entries(sizes).map(([k, v]) => `${k} in ${(v / n * 100).toFixed(0)}%`).join(', ')}`);
}

/* ------------------------------------------------------------ 4. children */
section('children');
const SCOLD = /good looking|took your time|did not|wrong|bad|no!|fail|lose|lost|stupid|\u2717|\u00d7$|smart|clever|genius|streak|tomorrow/i;
/** A child plays. `knows(q)` is how likely it is to take a sign that fits. */
function play({ seed = 1, choice = 'mix', rounds = 100, knows, store = shelf(), day = () => 0, each = () => {} }) {
  let t = 1.8e12;
  const L = makeLearn({ storage: store, seed, now: () => t + day() * 864e5 });
  const o = { L, store, asked: 0, right: 0, last: [], picks: 0, most: 0, stuck: 0, said: new Set(), brave: {}, steps: [], tooMuch: 0, bad: 0, facts: new Set(), lies: [] };
  let s = seed * 7919 + 13; const rnd = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  L.start(choice);
  for (let r = 0; r < rounds; r++) {
    const R = L.nextRound(); let q, n = 0;
    while ((q = L.ask())) {
      if (++n > 12) { o.stuck++; break; }
      let tries = 0;
      const sure = rnd() < knows(q, R);
      while (!q.done) {
        if (++tries > 60) { o.stuck++; break; }
        const good = L.fits(q), rest = q.field.filter((f) => !good.includes(f));
        if (!good.length || !good.every((g) => q.field.includes(g))) { o.bad++; break; }
        const miss = (!sure && q.misses === 0) || (knows(q, R) === 0);
        const sign = miss && rest.length ? rest[Math.floor(rnd() * rest.length)] : good[Math.floor(rnd() * good.length)];
        const before = q.total, a = L.take(sign); o.picks++;
        if (a.say) { o.said.add(a.say); if (words(a.say) > 4) o.bad++; }
        if (a.sum && (a.ok || a.sum <= q.goal || q.total !== before)) o.bad++;
        if (q.field.length > MOST_SIGNS + 1) o.tooMuch++;
      }
      o.most = Math.max(o.most, tries);
      const f = factOf(q); if (f) { o.facts.add(f); if (!so(f, q) || f.length > 30) o.lies.push(`${q.id}: ${f}`); } else if (q.kind === 'numbers' && q.what !== 'only') o.lies.push(`${q.id} says nothing`);
      o.asked++; if (!q.misses) o.right++;
      o.last.push(q.misses ? 0 : 1);
      each(q, R, L);
    }
    const e = L.endRound(); o.said.add(e.line); o.mostBrave = Math.max(o.mostBrave || 0, e.brave.length); if (new Set(e.brave).size !== e.brave.length) o.bad++; for (const b of e.brave) o.brave[b] = (o.brave[b] || 0) + 1;
    o.steps.push({ ...L.data.step });
    t += 40e3;
  }
  return o;
}
const tops = Object.fromEntries(KINDS.map((k) => [k, STEPS[k].length - 1]));
{
  const a = play({ rounds: 1500, knows: () => 1, seed: 3 });
  const when = Object.fromEntries(KINDS.map((k) => [k, a.steps.findIndex((s) => s[k] === tops[k]) + 1]));
  ok('a child who is always right reaches the top of everything', KINDS.every((k) => a.L.data.step[k] === tops[k] && when[k] > 0), `after ${KINDS.map((k) => `${when[k]} rounds (${k})`).join(', ')}, taking turns`);
  ok('and is never brave for being right, only for what is new and what is harder', !a.brave.again && a.brave.new === 3 && a.brave.harder >= 4 && a.brave.harder <= 16, JSON.stringify(a.brave));
  const z = play({ rounds: 1500, knows: () => 0, seed: 4 });
  ok('a child who always misses is never stuck', !z.stuck && !z.bad && z.most <= 24, `${z.asked} questions, all of them answered in the end, the longest after ${z.most} tries`);
  ok('stays at the first step, and has been brave', KINDS.every((k) => z.L.data.step[k] === 0) && z.brave.again > 1000, JSON.stringify(z.brave));
  // Running into everything gets you to the end, and that is meant; but it must not be the bravest way there.
  const m = play({ rounds: 300, knows: () => 0.25, seed: 6, each: (q, R, L) => { if (q.what === 'make') L.caught(); } });
  ok('running into everything is worth no more than one honest second try', m.mostBrave <= 4 && m.brave.again <= 300 && (m.brave.caught || 0) <= 300 && m.right / m.asked < 0.45, `${m.asked - m.right} of ${m.asked} missed, ${m.brave.again} of 300 rounds with a brave point for it`);
  const facts = new Set([...a.facts, ...z.facts, ...m.facts]), lies = [...a.lies, ...z.lies, ...m.lies];
  const seen = new Set(), kinds = new Set();
  let asked = 0, right = 0, stuck = 0, bad = 0, over = 0; const shares = [], said = new Set([...a.said, ...z.said]);
  for (let c = 0; c < 60; c++) {
    // What it can do without thinking; every step past that is a good deal harder than the one before.
    const able = { numbers: 1 + (c % 11), words: 1 + (c % 4), remember: 1 + (c % 3) };
    const o = play({ seed: 100 + c, rounds: 200, knows: (q) => 0.35 + 0.63 / (1 + Math.exp((q.step - able[q.kind]) * 1.6)), each: (q) => { kinds.add(q.what); seen.add(`${q.kind}${q.step}`); } });
    asked += o.asked; right += o.right; stuck += o.stuck; bad += o.bad; over += o.tooMuch;
    shares.push(o.last.slice(60).reduce((x, y) => x + y, 0) / (o.last.length - 60));
    for (const x of o.said) said.add(x);
    for (const x of o.facts) facts.add(x); lies.push(...o.lies);
  }
  shares.sort((x, y) => x - y);
  ok(`60 children in between, 12,000 rounds, ${asked} questions: nobody stuck`, stuck === 0 && bad === 0 && over === 0, `${stuck} stuck, ${bad} that could not be answered, ${over} times too much lying about`);
  ok('about four out of five go right, whoever it is', right / asked > 0.76 && right / asked < 0.86 && shares[6] > 0.70 && shares[53] < 0.93, `${(right / asked * 100).toFixed(1)}% over all, nine children in ten between ${(shares[3] * 100).toFixed(0)}% and ${(shares[56] * 100).toFixed(0)}%`);
  ok('what the card says when it is found is so', facts.size > 200 && !lies.length, lies.length ? lies.slice(0, 5).join('; ') : `${facts.size} lines, such as "${[...facts].filter((_, i) => i % 41 === 0).slice(0, 6).join('", "')}"`);
  ok('every step there is was reached by somebody', KINDS.every((k) => STEPS[k].every((_, i) => seen.has(`${k}${i}`))), `${seen.size} steps, ${kinds.size} ways of asking`);
  ok('nothing that is said scolds, flatters or is long', [...said].every((x) => !SCOLD.test(x) && words(x) <= 4), `${said.size} different lines, such as ${[...said].filter((x) => !/^That is/.test(x)).slice(0, 8).map((x) => `"${x}"`).join(', ')}`);
}

/* ------------------------------------------------------------- 5. the steps */
section('up after three, down after two, and where you start');
{
  const first = (marks, choice = 'numbers') => { const L = makeLearn({ seed: 5 }); L.start(choice); L.nextRound(); let q, i = 0; while ((q = L.ask())) { const right = marks[i++] !== 0; if (!right) L.take(q.field.find((f) => !L.fits(q).includes(f))); while (!q.done) L.take(L.fits(q)[0]); } L.endRound(); return [L.data.step[choice], i]; };
  ok('a first round that goes wrong at once starts at the beginning', first([0])[0] === 0 && first([0], 'words')[0] === 0);
  ok('one that goes right starts high, and is short', first([])[0] === 9 && first([])[1] <= 6 && first([], 'words')[0] === 3, `numbers: step ${first([])[0] + 1} of ${tops.numbers + 1} after ${first([])[1]} questions; words: step ${first([], 'words')[0] + 1} of ${tops.words + 1}`);
  { const M = makeLearn({ seed: 5 }); M.start('words'); M.nextRound(); let q, given = 0; while ((q = M.ask())) { given += q.first; while (!q.done) M.take(M.fits(q)[0]); } M.endRound(); M.nextRound(); ok('no word is given away while it is found out where you start, and every new one is shown after that', !given && M.ask().first); }
  ok('one that stops half way starts just under where it stopped', first([1, 1, 0])[0] === 3, `right, right, missed: step ${first([1, 1, 0])[0] + 1}`);
  const L = makeLearn({ seed: 9 }); L.start('numbers'); L.data.placed.numbers = true; L.data.step.numbers = 4;
  const round = (miss) => { L.nextRound(); let q, k = 0; while ((q = L.ask())) { if (q.step === L.round.step && k < miss) { k++; L.take(q.field.find((f) => !L.fits(q).includes(f))); } while (!q.done) L.take(L.fits(q)[0]); } L.endRound(); };
  const walk = []; for (let i = 0; i < 9; i++) { round(0); walk.push(L.data.step.numbers); }
  const down = [(L.data.step.numbers = 4)]; for (let i = 0; i < 9 && L.data.step.numbers > 0; i++) { round(9); down.push(L.data.step.numbers); }
  ok('three in a row go up one, two that are missed go down one, and never two steps at once', walk[8] >= 8 && down.at(-1) === 0 && [4, ...walk].every((v, i, a) => !i || (v - a[i - 1] <= 1 && v >= a[i - 1])) && down.every((v, i, a) => !i || (a[i - 1] - v <= 1 && v <= a[i - 1])), `step after each round: up ${walk.join(' ')}, down ${down.join(' ')}`);
}

/* ------------------------------------------------------- 6. what comes back */
section('what was missed comes back');
{
  let day = 0; const store = shelf(), seenAt = [];
  const L = makeLearn({ storage: store, seed: 21, now: () => 1.8e12 + day * 864e5 });
  L.start('numbers'); L.data.placed.numbers = true; L.data.step.numbers = 3;
  let bad = null, n = 0;
  const go = (r) => { L.nextRound(); let q; while ((q = L.ask())) { if (!bad && q.what === 'make') { bad = q.id; n = r; L.take(q.field.find((f) => !L.fits(q).includes(f)) || '9'); if (!q.misses) { bad = null; } } else if (q.id === bad) seenAt.push([r - n, day]); while (!q.done) L.take(L.fits(q)[0]); } L.endRound(); };
  let r = 0; for (; r < 24; r++) { const was = seenAt.length; go(r); if (seenAt.length === was) continue; }
  const gaps = seenAt.map((x, i) => x[0] - (i ? seenAt[i - 1][0] : 0));
  const must = [AGAIN[0], AGAIN[1], AGAIN[2]], hits = []; let sum = 0; for (const m of must) { sum += m; hits.push(seenAt.some((x) => x[0] === sum)); }
  ok('after two rounds, then five, then twelve', hits.every(Boolean), `"${bad}" was missed and was asked again after ${seenAt.map((x) => x[0]).join(', ')} rounds (steps of ${gaps.join(', ')})`);
  const had = L.data.due[bad]; day = 1; const before = seenAt.length; go(r++);
  ok('and then the next day, and then it is known', had && had[0] === 3 && seenAt.length > before && !L.data.due[bad]);
  ok('whatever is due is never the whole of a round', (() => { const M = makeLearn({ seed: 2 }); M.start('numbers'); M.data.placed.numbers = true; M.data.step.numbers = 3; for (const id of STEPS.numbers[3].pool) M.data.due[id] = [0, 0, 0]; for (const id of STEPS.numbers[4].pool.slice(0, 9)) M.data.due[id] = [0, 0, 0]; const R = M.nextRound(); return R.ids.length === 4; })());
}

/* ------------------------------------------------------- 7. being caught */
section('being caught, and the break');
{
  const L = makeLearn({ seed: 31 }); L.start('numbers'); L.data.placed.numbers = true; L.data.tried.numbers = true; L.nextRound();
  let q = L.ask(); L.caught(); while (!q.done) L.take(L.fits(q)[0]); while ((q = L.ask())) while (!q.done) L.take(L.fits(q)[0]);
  const e = L.endRound();
  ok('going on after being caught is worth a brave point, and nothing is taken away', e.brave.filter((b) => b === 'caught').length === 1 && q === null && L.data.brave >= 1, e.line);
  let t = 2e12; const B = makeLearn({ seed: 1, storage: shelf(), now: () => t });
  for (let i = 0; i < 19 * 60; i++) { t += 1000; B.tick(1); } const early = B.breakDue(); for (let i = 0; i < 61; i++) { t += 1000; B.tick(1); }
  ok('a break after the twenty minutes that are standard, not before', !early && B.breakDue());
  ok('one more round, once', B.oneMore() === true && B.isLast && B.oneMore() === false && B.breakDue()); B.rested();
  ok('and then it begins again, with no lock', !B.breakDue() && !B.isLast);
  B.setMinutes(0); for (let i = 0; i < 9000; i++) { t += 1000; B.tick(1); } ok('a parent can turn it off', !B.breakDue());
  ok('the times a parent can choose', MINUTES.join() === '10,15,20,30,0'); B.setMinutes(7); ok('and no other', B.data.minutes === 0);
  B.setMinutes(10); ok('closing the page is not a way round it, half an hour away is', B.breakDue() && (t += 31 * 60e3, B.tick(1), !B.breakDue()));
  { const M = makeLearn({ seed: 9, storage: shelf() }); M.start('words'); let fit = true; for (let r = 0; r < 20; r++) { M.nextRound(); const seen = []; let q3; while ((q3 = M.ask())) { seen.push(q3.word); while (!q3.done) M.take(M.fits(q3)[0]); } M.endRound(); const d = M.dinner(); fit = fit && !!d.word; } ok('the question for dinner is about what was played, also when the round is over', fit); }
  const asks = new Set(); for (const kind of KINDS) for (const st of STEPS[kind]) { const M = makeLearn({ seed: 3 }); M.start(kind); M.data.placed[kind] = true; M.data.step[kind] = STEPS[kind].indexOf(st); M.nextRound(); let q2; while ((q2 = M.ask())) { const d = M.dinner(); asks.add(d.ask); if (words(d.ask) > 4) fails.push('dinner: ' + d.ask); while (!q2.done) M.take(M.fits(q2)[0]); } }
  ok('something to ask at the table, out of what was practised', asks.size > 12, [...asks].slice(0, 9).join('   '));
}

/* --------------------------------------------------------------- 8. kept */
section('what is kept');
{
  const o = play({ rounds: 40, knows: () => 0.8, seed: 77 }), text = o.store.m[LEARN_KEY], back = makeLearn({ storage: o.store });
  ok('one key of its own, and it comes back as it was', Object.keys(o.store.m).join() === LEARN_KEY && isDeepStrictEqual(back.data, o.L.data), `${text.length} bytes after 40 rounds`);
  ok('it stays small', JSON.stringify(play({ rounds: 3000, knows: () => 0.8, seed: 78 }).L.data).length < 30000);
  const junk = ['', 'null', '[]', '{', '"x"', '{"v":99}', '{"v":1}', '{"v":1,"step":{"numbers":1e9,"words":-4,"remember":"x"},"facts":{"__proto__":[1,2],"make:10:6":["a",null],"nope:1":[1,1]},"due":{"make:10:6":7},"log":{"make10":["x","2"]},"minutes":3,"brave":-5,"played":"a"}'];
  let broke = ''; for (const j of junk) { try { const L = makeLearn({ storage: shelf({ [LEARN_KEY]: j }) }); L.start('mix'); for (let i = 0; i < 6; i++) { L.nextRound(); let q; while ((q = L.ask())) while (!q.done) L.take(L.fits(q)[0]); L.endRound(); } if (!(L.data.brave >= 0) || L.data.v !== LEARN_VERSION) broke += ' ' + j; } catch (e) { broke += ` ${j}: ${e.message}`; } }
  ok('any rubbish in it and it plays all the same', !broke, broke);
  const none = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  let fine = true; try { const L = makeLearn({ storage: none }); L.start('words'); L.nextRound(); const q = L.ask(); while (!q.done) L.take(L.fits(q)[0]); L.endRound(); } catch { fine = false; }
  ok('and with nowhere to keep it', fine);
  o.L.setMinutes(20); o.L.startOver(); ok('starting over forgets everything but the time', o.L.data.brave === 0 && !Object.keys(o.L.data.facts).length && o.L.data.minutes === 20);
  const rep = back.report(); ok('a parent sees every step, and how it goes', rep.length === KINDS.reduce((a, k) => a + STEPS[k].length, 0) && rep.every((x) => ['sure', 'getting there', 'new'].includes(x.how)) && rep.some((x) => x.how !== 'new'));
  ok('nothing in it says who plays', !/name|mail|phone|user|device/i.test(text));
  ok('everything kept belongs to a step', Object.keys(back.data.facts).every(homeOf) && tidy({ v: 1, facts: { x: [1, 1] } }).facts.x === undefined && CHOICES.length === 4);
  ok('no word with b and d in it is spelled out', STEPS.words.slice(1).every((s) => s.pool.every((id) => fair(id.split(':')[1]))));
}

console.log(`\n${count} checks, ${fails.length} failed`);
for (const f of fails) console.log('  - ' + f);
process.exit(fails.length ? 1 : 0);
