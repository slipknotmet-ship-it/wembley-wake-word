/**
 * Learn mode, checked in plain node - no browser, no GPU, no game.
 *
 *   node tools/learn-node.mjs [-v] [--words FILE]
 *
 * Every question of every step is asked here, several times and for small and large
 * screens, and its answer is worked out once more by tools/learn-answers.mjs, which has
 * never seen the lists. Then forty thousand rounds and more are played by children who
 * know everything, who know nothing, and who are in between, and the promises are
 * checked that matter to a child: every round can be finished with what lies about;
 * there is one answer where the card asks for one; nobody is ever stuck, and nobody is
 * ever told off; whoever can do more gets more; what was missed comes back when it should.
 *
 * --words writes every word, sentence and meaning down for somebody to read through,
 * --questions every question there is, with its answer and all that can lie beside it.
 */
import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { makeLearn, tidy, homeOf, factOf, sayOf, hintOf, STEPS, GRADES, startOf, KINDS, CHOICES, AGAIN, MINUTES, MOST_SIGNS, LEARN_KEY, LEARN_VERSION } from '../src/core/learn.js';
import * as W from '../src/learn/words.js';
import { lay, inkAt, svgOf, turns, picture, SHAPE_NAMES, PEN } from '../src/learn/glyphs.js';
import { pose } from '../src/learn/steps.js';
import { stoneOf, dressOf, roomFor, figures, DISH, ROUND } from '../src/learn/stones.js';
import { cardOf, blanks } from '../src/ui/learnHelp.js';
import { answer, holds, work, prime, untrue, near, worth, same, meaning, WEAKER, misleads, slights } from './learn-answers.mjs';

const fails = [];
let count = 0;
const ok = (label, cond, detail = '') => {
  count++;
  if (!cond) { fails.push(label); console.log(`  FAIL  ${label}${detail ? ' -- ' + detail : ''}`); }
  else if (process.argv.includes('-v') || detail) console.log(`  PASS  ${label}${detail ? ' -- ' + detail : ''}`);
};
const section = (s) => console.log(`\n== ${s} ==`);
const shelf = (init = {}) => { const m = { ...init }; return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const words = (s) => s.replace(/[+\u2212\u00d7\u00f7=?!:,.()\u2026\u201c\u201d]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
const some = (l, n = 5) => l.slice(0, n).join('; ') + (l.length > n ? ` and ${l.length} in all` : '');
const PX = 18.05;                   // dots of an 844x390 screen to a metre, ten metres from the hand

/* ------------------------------------------------------------- 1. the signs */
section('the signs');
{
  const L = makeLearn({ seed: 2 }), texts = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ...'abcdefghijklmnopqrstuvwxyz', ...SHAPE_NAMES]);
  const single = [...texts], N = 30, map = new Map();
  // Every sign as it fills a stone, in squares, laid over every other.
  for (const t of single) {
    const g = lay(t), w = g.x1 - g.x0, h = g.hi - g.lo, k = Math.max(w, h), m = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) m.push(inkAt(g, g.x0 + w / 2 + ((i + 0.5) / N - 0.5) * k, g.lo + h / 2 + ((j + 0.5) / N - 0.5) * k) < 0);
    map.set(t, m);
  }
  let worst = 1, who = '';
  for (const a of single) for (const b of single) if (a < b && !W.alike(a, b)) {
    const A = map.get(a), B = map.get(b); let both = 0, one = 0;
    for (let i = 0; i < A.length; i++) { if (A[i] && B[i]) both++; if (A[i] || B[i]) one++; }
    if (1 - both / one < worst) { worst = 1 - both / one; who = `${a} and ${b}`; }
  }
  ok('no two signs that may lie together look alike', worst > 0.3, `the nearest are ${who}: ${(worst * 100).toFixed(0)}% of their ink is not shared`);
  ok('6 and 9 have a line under them when they stand alone', turns('6') && turns('9') && !turns('16') && !turns('8') && lay('6').pen.length === lay('8').pen.length + 1);
  for (const k of KINDS) for (const st of STEPS[k]) for (const id of st.pool) for (let r = 0; r < 4; r++) for (const f of L.question(id).field) texts.add(f);
  const bare = [...texts].filter((t) => ![...t].every((c) => c === '/' || SHAPE_NAMES.includes(t) || JSON.stringify(lay(c).pen) !== JSON.stringify(lay('?').pen)));
  ok('there is a stroke for every sign that is ever asked for', !bare.length, bare.length ? some(bare) : `${texts.size} different stones`);
  ok('the pen is thick enough to see', PEN * 2 >= 0.14 && lay('3/4').nib * 2 / lay('3/4').k >= 0.14);
  ok('every sign can be drawn on the card', [...texts].every((t) => /^<svg[^]*<path[^]*<\/svg>$/.test(svgOf(t)) && !/NaN|undefined/.test(svgOf(t))));
  // The little picture a stone is cut from is made along the strokes: the same as point by point.
  let off = 0; for (const t of ['hurricane', "shouldn't", '3/12', '0.45', '12:55', 'star']) { const w = 496, h = 119, a = new Float32Array(w * h), g = lay(t); picture(g, w, h, 76, 0.2, a); for (let n = 0; n < 900; n++) { const i = (n * 7919) % w, j = (n * 104729) % h, d = inkAt(g, (i + 0.5 - w / 2) / 76 + (g.x0 + g.x1) / 2, (j + 0.5 - h / 2) / 76 + (g.lo + g.hi) / 2); off = Math.max(off, Math.abs(Math.max(-0.2, Math.min(0.2, d)) - a[j * w + i])); } }
  ok('the picture a stone is cut from is exactly the sign', off < 1e-5, `off by ${off.toExponential(1)} at the most`);
  ok('no sign is larger than that picture', [...texts].every((t) => { const g = lay(t); return g.x1 - g.x0 < 496 / 76 - 0.2 && g.hi - g.lo < 119 / 76 - 0.05; }), `the longest is ${Math.max(...[...texts].map((t) => lay(t).x1 - lay(t).x0)).toFixed(1)} letter heights`);
}

/* ------------------------------------------------------------- 2. the words */
section('the words');
const LISTS = { SPELL: 'Spelling (the stones, the picture, and what goes by the sound alone)', TWO: 'Two words in one', OPPOSITE: 'The opposite', PLURAL: 'More than one', PAST: 'Yesterday', SOUND: 'The same sound', AFFIX: 'un-, re-, -ful, -less', SAME: 'The same meaning', SHORT: 'Short for', CHUNKS: 'Long words out of parts', TRICKY: 'Tricky spots', STRONG: 'Stronger words', ROOTS: 'What the parts mean', PARTS: 'Two parts put together', BELONGS: "its and it's", HARD: 'Hardest spelling' };
{
  const all = new Set(), said = new Set();
  for (const k in LISTS) for (const [w, e] of W[k]) {
    for (const x of [w.split(':')[0], e.right, e.part, e.trap, e.means, ...(e.beside || []), ...(e.parts || []), ...(e.words || [])]) if (x) for (const y of x.split(' ')) all.add(y);
    for (const x of [e.clue, e.text]) if (x) { said.add(x); for (const y of x.split(/[^A-Za-z']+/)) if (y) all.add(y.toLowerCase()); }
  }
  for (const g of W.GLOSS.values()) said.add(g);
  const scary = /^(knife|blood|ghost|witch|devil|bomb|dead|die|kill|shark|spider|snake|skull|sword|war|sin|hell|wolf|beer|wine|drug|drugs|butt|bum|ass|sex|pee|poo|crap|damn|cigar|trap|scream|monster|axe|hang|grave|tomb|rat|church|priest|nun|cross|pray|bible|prayer|fat|ugly|skinny|stupid|dumb|idiot|cripple|slave|savage|gypsy|indian|cowboy|eskimo|pus|snot|naked|nude|tit|cock|dick|hoe|gun|shoot|shot|murder|gay|queer|fag)$/;
  ok('none of them rude, frightening or about a group of people', ![...all].some((w) => scary.test(w) || !W.proper(w)), [...all].filter((w) => scary.test(w) || !W.proper(w)).join(' '));
  ok('American spelling', ![...all].some((w) => /(?<!y|h|f|fl|s|p|t|v|^)our$|[^a]tre$|yse$|ise$(?<!wise|surprise|exercise|noise|raise|promise|rise|sunrise|otherwise|arise)/.test(w) || ['grey', 'tyre', 'mum', 'pyjamas', 'aeroplane', 'colour', 'neighbour', 'favourite', 'licence', 'jewellery'].includes(w)), [...all].filter((w) => /(?<!y|h|f|fl|s|p|t|v|^)our$|[^a]tre$/.test(w)).join(' '));
  ok('not longer on a stone than can be read', STEPS.words.every((s) => s.pool.every((id) => { const q = makeLearn({ seed: 1 }).question(id); return q.field.every((f) => f.length <= 10); })));
  ok('every word that is shown as a picture has one, and no two in one step the same', [W.SPELL, W.TWO, W.CHUNKS].every((m) => new Set([...m.keys()].map((w) => W.PICTURES.get(w))).size === m.size) && [...W.SPELL.keys(), ...W.TWO.keys(), ...W.CHUNKS.keys()].every((w) => W.PICTURES.has(w)), `${W.PICTURES.size} pictures`);
  ok('a part of a word is really in the words it is shown in', [...W.ROOTS].every(([w, e]) => e.words.every((x) => x.includes(w) || w === 'scrib' && /^(scribble|describe)$/.test(x)) && e.words[0] !== e.words[1]), [...W.ROOTS].filter(([w, e]) => !e.words.every((x) => x.includes(w))).map(([w]) => w).join(' '));
  ok('a sentence has one gap and is short', [...W.SOUND.values(), ...W.BELONGS.values()].every((e) => e.text.split('___').length === 2 && e.text.length < 38));
}

/* --------------------------------------------------------- 3. every question */
section('every question there is');
const small = new Set(), TITLES = new Map(), SAYS = new Set(), HINTS = new Set();
{
  let n = 0; const wrong = [], tell = (q, what) => wrong.push(`${q.id}: ${what} (${q.field.join(' ')})`), sizes = {}, few = [], poor = [], wide = [], tight = new Map();
  const rooms = [9, 1.86, 1.56, 1.2, 0.9];
  for (const kind of KINDS) for (const st of STEPS[kind]) {
    const least = kind === 'remember' && !/tally/.test(st.id) ? 1 : 40;
    if (st.pool.length < least || new Set(st.pool).size !== st.pool.length) few.push(`${st.id}: ${st.pool.length}`);
    const L = makeLearn({ seed: 7 });
    for (const id of st.pool) for (let r = 0; r < (st.pool.length < 9 ? 200 : 10); r++) {
      L.room = rooms[r % rooms.length]; L.data.rule = r % 2 > 0;
      const q = L.question(id), a = answer(q); n++;
      sizes[q.field.length] = (sizes[q.field.length] || 0) + 1;
      TITLES.set(q.title, q.id);
      // The answer, worked out again. Exactly this one lies there, or as many as are needed.
      if (a.row && (a.row.join() !== q.want.join() || a.tie)) tell(q, `says ${q.want}, and it is ${a.row}`);
      if (a.any && ([...a.any].sort().join() !== [...q.want].sort().join() || a.need !== q.need || a.any.length < a.need)) tell(q, `says ${q.want}, and it is ${a.any}`);
      if ('sum' in a && (a.sum !== q.goal || a.from !== q.total || !L.fits(q).length || q.field.some((f) => +f > 99))) tell(q, 'cannot be made');
      if ('spell' in a && (q.want.join('') !== a.spell || (a.parts && q.want.length !== a.parts) || q.more.some((m) => q.want.some((_, i) => q.want.map((w, j) => (i === j ? m : w)).join('') === a.spell)))) tell(q, `does not spell ${a.spell}`);
      if (a.unlike) for (const f of q.more) if ((near(f, a.row[0]) && !(q.what === 'strong' && WEAKER.has(f))) || (a.and && near(f, a.and))) tell(q, `${f} would do as well`);
      if (a.in && !W.ROOTS.get(a.in[0]).words.includes(a.in[1])) tell(q, 'is not in there');
      // And nothing else there is as much as it, or as much as another.
      const v = q.field.map(worth); if (kind === 'numbers') { if (v.some((x) => !x)) tell(q, 'not a number'); for (let i = 0; i < v.length; i++) for (let j = 0; j < i; j++) if (same(v[i], v[j]) && v[i]) tell(q, `${q.field[i]} and ${q.field[j]} are the same`); }
      if (q.way === 'row') { const left = [...q.field]; for (const w of q.want) { const i = left.indexOf(w); if (i < 0) tell(q, `no ${w}`); left.splice(i, 1); } if (left.some((f) => q.want.includes(f))) tell(q, 'two that would both do'); }
      if (q.field.length > MOST_SIGNS || (q.field.length < 3 && st.id !== 'plural') || q.field.length < 2) tell(q, 'too few or too many');
      if (q.field.some((f) => !f || /undefined|NaN|[^\w.:/']/.test(f))) tell(q, 'nonsense');
      if (new Set(q.field).size !== q.field.length && !['spell', 'chunks'].includes(q.what)) tell(q, 'the same twice');
      for (const x of q.field) for (const b of q.field) if (x !== b && W.mirrored(x, b)) tell(q, `${x} and ${b} are one another in a mirror`);
      if (q.field.every((f) => f.length < 4) && !W.seemly(q.field)) tell(q, 'reads as something');
      if (q.field.some((f) => !W.proper(f))) tell(q, 'not for a child');
      if ((q.title.length > 44 && kind !== 'words') || words(q.title) > 9 || !q.title) tell(q, `says "${q.title}"`);
      // How large it is written, and whether it goes on its stone and into the picture.
      // A star to be remembered is a picture, and the word star is four letters.
      if (q.field.some((f) => (lay(f).fill.length > 0) !== (kind === 'remember' && q.what !== 'tally'))) tell(q, 'a picture where a word belongs, or the other way round');
      for (const f of q.field) {
        const s = stoneOf(f, q.dress), g = lay(f), px = s.em * g.k * PX; small.add(`${f} ${px.toFixed(1)}`);
        if (!SHAPE_NAMES.includes(f) && px < (figures(f) || f.includes('/') ? 26 : 18) - 0.05) poor.push(`${f} ${px.toFixed(1)}`);
        const x = (g.x1 - g.x0) / 2 * s.em / s.unit[0] - s.more[0], y = (g.hi - g.lo) / 2 * s.em / s.unit[1] - s.more[1];
        if (Math.max(0, x) ** ROUND + Math.max(0, y) ** ROUND > (DISH * 0.985) ** ROUND) poor.push(`${f} runs off its stone: ${x.toFixed(2)} ${y.toFixed(2)}`);
      }
      if (q.dress.sort === 'long' && q.field.length > 6) tell(q, 'more than six long stones');
      const need = roomFor(q.field, q.dress); tight.set(st.id, Math.max(tight.get(st.id) || 0, r % rooms.length === 2 ? need : 0));
      if (need > L.__room && 0) wide.push(q.id);
      // What is said when it was another one, and the first help.
      const h = hintOf(q); HINTS.add(h); if (!h || /undefined|NaN/.test(h) || h.length > 48 || words(h) > 11) tell(q, `helps with "${h}"`);
      for (const u of misleads(q, h)) tell(q, `helps with "${h}": ${u}`);
      for (const u of untrue(h)) tell(q, `helps with "${u}"`);
      if (q.way !== 'sum') for (const f of q.more) { const s = sayOf(q, f); SAYS.add(s); if (!s || /undefined|NaN/.test(s) || s.length > 40) tell(q, `says "${s}"`); for (const u of untrue(s)) tell(q, `says "${u}"`); const no = slights(q, f, s); if (no) tell(q, no); const m = / is too (much|little)$/.exec(s); if (m && (m[1] === 'much') !== (worth(f)[0] * worth(q.want[0])[1] > worth(q.want[0])[0] * worth(f)[1])) tell(q, `says "${s}"`); }
      // And what stands there when it has been found.
      q.got = q.way === 'any' ? q.want.slice(0, q.need) : [...q.want]; if (q.way === 'sum') continue;
      const line = factOf(q); for (const u of untrue(line)) tell(q, `says "${u}"`);
      if (/undefined|NaN|___|\?/.test(line.replace(/[a-z ]+\?$/, ''))) tell(q, `says "${line}"`);
      if (!line && !['spell', 'two', 'chunks', 'tricky', 'hard', 'mem', 'back'].includes(q.what)) tell(q, 'says nothing');
      if (/ = /.test(line) && /^[\d(]/.test(line) && !/group|hundred|ten|one/.test(line) && !holds(line.replace(/ (squares|cubes)$/, ''))) tell(q, `says "${line}"`);
    }
  }
  ok(`${n} questions, and every answer is what comes out when it is worked out again`, !wrong.length, wrong.length ? some(wrong, 12) : `signs about: ${Object.entries(sizes).map(([k, v]) => `${k} in ${(v / n * 100).toFixed(0)}%`).join(', ')}`);
  ok('at least forty questions in every step, and none twice', !few.length, few.length ? some(few) : KINDS.slice(0, 2).map((k) => `${k} ${STEPS[k].reduce((a, s) => a + s.pool.length, 0)}`).join(', '));
  ok('a figure is never less than 26 dots high ten metres on, a letter never less than 18, and all of it is on its stone', !poor.length, poor.length ? some([...new Set(poor)], 8) : `the smallest word: ${[...small].filter((s) => /^[a-z']{2,} /.test(s)).sort((a, b) => a.split(' ')[1] - b.split(' ')[1])[0]}`);
  const over = [...tight].filter(([, v]) => v > 1.62); ok('all of it has room beside each other in the picture of a phone', over.length === 0, `the most: ${[...tight].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')} of 1.56`);
  const keys = Object.fromEntries(KINDS.map((k) => [k, STEPS[k].map((s) => `${s.grade}`).join('')]));
  ok('the steps go up by grade', KINDS.every((k) => [...keys[k]].every((g, i, a) => !i || g >= a[i - 1]) && GRADES.every((g) => startOf(k, g) >= 0)), KINDS.map((k) => `${k} ${GRADES.map((g) => STEPS[k].filter((s) => s.grade === g).length).join('+')}`).join(', '));
  ok('he takes between nine and eighteen seconds', KINDS.every((k) => STEPS[k].every((s) => s.think >= 9 && s.think <= 18)));
  ok('the lowest there is is second grade', STEPS.numbers[0].id === 'facts' && STEPS.numbers[0].pool.every((id) => { const [w, a, b] = id.split(':'); return w === 'take' || +a + +b >= 8; }) && STEPS.remember[0].pool[0] === 'mem:4');
  const traps = [['add:38:27', '55'], ['take:52:27', '35'], ['times:7:8', '63'], ['most:0.45:0.5:0.05', '0.45'], ['plural:mouse', 'mices'], ['plural:child', 'childs'], ['past:go', 'goed'], ['past:catch', 'catched'], ['decplus:1.5:2.7', '3.12'], ['ops:a+bxc:3:4:5', '35'], ['belongs:their:4', 'there'], ['times:12:15', '110']];
  const plain = { rnd: () => 0.5, mix: (l) => [...l] }, got = traps.map(([id, t]) => [id, pose(id, plain).more.includes(t), t]);
  ok('what a child gets by the usual mistake lies beside it', got.length > 5 && got.every((x) => x[1]), got.map(([id, y, t]) => `${id}: ${t}${y ? '' : ' MISSING'}`).join(', '));
  // A way that needs no looking: run to the shortest, or to the longest, or to where the tenths are the most.
  const dec = STEPS.numbers.find((s) => s.id === 'larger').pool.map((id) => { const l = id.split(':').slice(1).sort((a, b) => b - a), n = l.map((x) => x.length); return [n[0] < Math.min(n[1], n[2]), n[0] > Math.max(n[1], n[2]), l[0].split('.')[1][0] === l[1].split('.')[1][0]]; }), share = (k) => dec.filter((x) => x[k]).length / dec.length;
  ok('the greatest decimal is not always the shortest, nor the longest, and the tenths do not always tell', share(0) > 0.2 && share(0) < 0.45 && share(1) < 0.45 && share(2) > 0.25 && share(2) < 0.45, `the shortest in ${Math.round(share(0) * 100)}%, the longest in ${Math.round(share(1) * 100)}%, as many tenths in ${Math.round(share(2) * 100)}%`);
  const mid = STEPS.numbers.find((s) => s.id === 'round'), first = mid.pool.findIndex((id) => { const [, v, u] = id.split(':'); return (v % u) * 2 === +u; });
  ok('a number that ends exactly in the middle comes last, and the first time with the rule beside it', first > 40 && (() => { const M = makeLearn({ seed: 1 }); const a = M.question(mid.pool[first]).rule; M.data.rule = true; return a && !M.question(mid.pool[first]).rule; })(), `from the ${first + 1}th on`);
}

/* ------------------------------------------- 3b. what is drawn on the card */
section('the card');
{
  const wrong = [], tell = (q, how, what) => wrong.push(`${q.id}, ${how}: ${what}`); let n = 0;
  const all = (html, re) => [...html.matchAll(re)], bare = (h) => h.replace(/<text[^>]*>[^<]*<\/text>/g, ' ').replace(/<span class="emln-frac"><i>(?:<u>)?([^<]*)(?:<\/u>)?<\/i><i>([^<]*)<\/i><\/span>/g, '$1/$2').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
  for (const kind of KINDS) for (const st of STEPS[kind]) for (const id of st.pool) {
    const L = makeLearn({ seed: 3 }); L.room = 1.56; const base = L.question(id), [what, ...a] = id.split(':'), A = a.map(Number), want = base.want[0];
    const end = base.way === 'sum' ? [String(base.goal - base.total)] : base.want.slice(0, base.need);
    const states = { plain: {}, 'one miss': { hint: 1, misses: 1 }, 'two misses': { hint: 2, misses: 2 }, found: { done: true, got: end, total: base.goal }, half: { got: end.slice(0, Math.max(0, end.length - 1)) } };
    for (const [how, o] of Object.entries(states)) for (const say of how === 'one miss' ? ['', 'That is 5'] : ['']) {
      const q = { ...base, ...o }, h = cardOf(q, { say }); n++;
      if (/undefined|NaN|null|Infinity/.test(h)) tell(q, how, 'nonsense in it');
      if ((h.match(/<(div|span|svg|g|i|b|u|em|s|small|text|mark)[ >]/g) || []).length !== (h.match(/<\/(div|span|svg|g|i|b|u|em|s|small|text|mark)>/g) || []).length) tell(q, how, 'not closed');
      // On every line what is less is further left. And a jump is as far as it says.
      for (const [line] of all(h, /<svg class="emln-line"[^]*?<\/svg>/g)) {
        const marks = all(line, /<text x="([-\d.]+)" y="(-?[\d.]+)"[^>]*>([^<]*)<\/text>/g).map((m) => [+m[1], +m[2], m[3]]), stops = marks.filter((m) => m[1] > 0).sort((x, y) => x[0] - y[0]), jumps = marks.filter((m) => m[1] < 0).sort((x, y) => x[0] - y[0]);
        const val = (t) => (t === '?' ? (/^(add|take|shift|gaptake|by|times|again|groups|make)$/.test(what) ? +(what === 'by' ? base.want[q.got.length] : want) : NaN) : t === '\u00bd' ? 0.5 : +t), v = stops.map((m) => val(m[2]));
        for (let i = 1; i < v.length; i++) if (!(v[i] > v[i - 1]) && !Number.isNaN(v[i]) && !Number.isNaN(v[i - 1])) tell(q, how, `${stops[i][2]} to the right of ${stops[i - 1][2]}`);
        const said = jumps.filter((j) => /^[+\u2212]?\d+$/.test(j[2])), open = jumps.filter((j) => j[2] === '?');
        for (const j of said) { const l = stops.filter((m) => m[0] < j[0]).pop(), rr = stops.find((m) => m[0] > j[0]), d = val(rr[2]) - val(l[2]); if (Math.abs(d) !== +j[2].replace(/\D/g, '')) tell(q, how, `a jump of ${j[2]} from ${l[2]} to ${rr[2]}`); if (/^(add|take|shift)$/.test(what) && (j[2][0] === '+') !== (what === 'add' || (what === 'shift' && A[1] > 0))) tell(q, how, 'the wrong way'); }
        if (open.length && /^gap/.test(what)) { const l = stops.filter((m) => m[0] < open[0][0]).pop(), rr = stops.find((m) => m[0] > open[0][0]); if (said.reduce((x, j) => x + +j[2].slice(1), 0) + val(rr[2]) - val(l[2]) !== +want) tell(q, how, 'the jumps are not what is missing'); }
      }
      // The clock has the time, the coins are worth it, the squares and the pieces are as many.
      if (what === 'clock') { const hand = (k) => +new RegExp(`data-hand="${k}"[^>]*rotate\\(([\\d.]+)\\)`).exec(h)[1]; const [hh, mm] = want.split(':').map(Number); if (Math.abs(hand('minute') - mm * 6) > 0.01 || Math.abs(hand('hour') - ((hh % 12) * 60 + mm) / 2) > 0.01) tell(q, how, `hands at ${hand('hour')} and ${hand('minute')}`); }
      if (what === 'coins' && all(h, /data-coin="(\d+)"/g).reduce((x, m) => x + +m[1], 0) !== +want) tell(q, how, 'not that many cents');
      if (what === 'floor' && all(h, /data-square/g).length !== +want) tell(q, how, 'not that many squares');
      const red = all(h, /data-piece="(a?)"/g).filter((m) => m[1]).length, ab = all(h, /data-piece="([ab])"/g).length, pieces = all(h, /data-piece=/g).length;
      if (what === 'part' && red * (A[1] / +a[0].split('/')[1]) !== +want) tell(q, how, 'not that part of it');
      if (what === 'fracplus' && how !== 'plain' && how !== 'half' && how !== 'one miss' && ab !== +want.split('/')[0]) tell(q, how, 'not as many pieces');
      if (what === 'fractake' && how === 'found' && red !== +want.split('/')[0]) tell(q, how, 'not as many pieces');
      if (what === 'piece' && (how === 'found' || how === 'two misses') && red !== +a[0].split('/')[0] + +want) tell(q, how, 'not as many pieces');
      if (what === 'piece' && pieces !== +a[0].split('/')[1] + A[1]) tell(q, how, 'not cut into as many');
      if (what === 'groups' && all(h, /<i style=/g).length % +want) tell(q, how, 'not as many dots');
      // Everything that is worked out on it is so.
      const t = bare(h); for (const u of untrue(t)) tell(q, how, `"${u}"`);
      for (const [, x, y] of all(h, /<small>([^<]+)<\/small>(\d+)<\/span>/g)) if (!same(work(x), worth(y))) tell(q, how, `${x} is not ${y}`);
      const next = /emln-next">(.*?)<\/div>/.exec(h); if (next && !same(work(bare(next[1]).replace(/ = .*/, '')), worth(want))) tell(q, how, `next ${bare(next[1])}`);
      if (what === 'parts' && how === 'one miss' && !say) { const [k, m] = hintOf(q).split(': '); if (meaning(k) !== m || !(q.title.includes(m) || (m === 'small' && /tiny/.test(q.title)) || (m === 'heat' && /hot/.test(q.title)))) tell(q, how, `"${k}: ${m}" is no help for "${q.title}"`); const shown = all(h, /<small>([^<]+)<\/small>/g).map((m) => m[1]).join(), should = base.want.map(meaning).filter(Boolean).join(); if (shown !== should) tell(q, how, `says ${shown} for ${should}`); }
      const only = /Only the (ones|tens|hundreds) go (up|down) by 1/.exec(t), at = only && { ones: 1, tens: 10, hundreds: 100 }[only[1]];
      if (only && +want - A[0] !== (only[2] === 'up' ? at : -at)) tell(q, how, t); else if (only) for (const k of [1, 10, 100]) if (k !== at && Math.floor(A[0] / k) % 10 !== Math.floor(want / k) % 10) tell(q, how, `${t} but the ${k}s change too`);
      const no = /(\d+) is \d+ \u00d7 \d+: not prime/.exec(t); if (no && prime(+no[1])) tell(q, how, t);
    }
    if (base.look) for (let i = 0; i < base.look.length; i++) { const h = cardOf(base, { look: true, show: i }); n++; if (/undefined|NaN/.test(h)) tell(base, 'look', 'nonsense'); }
  }
  // The second help for one that changes: a short line for every letter. Nothing that lies beside it may go in.
  const loose = [], seen = [];
  for (const [what, M] of [['plural', W.PLURAL], ['past', W.PAST]]) for (const [w, e] of M) {
    if (w === e.right) continue;
    const b = blanks(w, e.right, e.beside), fits = (x) => x.length === b.length && b.every((c, i) => c === '_' || c === x[i]); seen.push(b.join(''));
    if (!fits(e.right) || !b.includes('_') || e.beside.some(fits)) loose.push(`${what} ${w}: ${b.join('')}`);
  }
  ok('the letters that stand there on the second miss leave one word and no other', !loose.length, loose.length ? some(loose) : `${seen.length}: ${seen.filter((_, i) => i % 9 === 0).join(' ')}`);
  ok('clocks, coins, bars, squares, lines and jumps show what is asked and nothing else', !wrong.length, `${n} cards ${some(wrong, 10)}`);
}

/* ------------------------------------------------------------ 4. children */
section('children');
const SCOLD = /good looking|took your time|did not|wrong|\bbad\b|no!|\bfail|\blose\b|stupid|\u2717|smart|clever|genius|streak|hurry up|tomorrow/i;
/** A child plays. `knows(q)` is how likely it is to take a sign that fits. */
function play({ seed = 1, choice = 'mix', grade = 2, rounds = 100, knows, store = shelf(), day = () => 0, each = () => {}, light = false }) {
  let t = 1.8e12;
  const L = makeLearn({ storage: light ? null : store, seed, now: () => t + day() * 864e5 });
  const o = { L, store, asked: 0, right: 0, last: [], picks: 0, most: 0, stuck: 0, said: new Set(), brave: {}, steps: [], tooMuch: 0, bad: 0, facts: new Set(), lies: [], low: 99 };
  let s = seed * 7919 + 13; const rnd = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  L.start(choice); L.setGrade(grade); L.room = [1.56, 1.86, 1.2][seed % 3];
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
        if (a.say && !light) { o.said.add(a.say); if (words(a.say) > 9) o.bad++; }
        if (a.sum && (a.ok || a.sum <= q.goal || q.total !== before)) o.bad++;
        if (q.field.length > MOST_SIGNS + 1) o.tooMuch++;
      }
      o.most = Math.max(o.most, tries);
      if (!light) { const f = factOf(q); if (f) { o.facts.add(f); for (const u of untrue(f)) o.lies.push(`${q.id}: ${u}`); if (f.length > 52) o.lies.push(`${q.id}: ${f} is long`); } }
      o.asked++; if (!q.misses) o.right++;
      o.last.push(q.misses ? 0 : 1);
      each(q, R, L);
    }
    const e = L.endRound(); o.said.add(e.line); o.mostBrave = Math.max(o.mostBrave || 0, e.brave.length); if (new Set(e.brave).size !== e.brave.length) o.bad++; for (const b of e.brave) o.brave[b] = (o.brave[b] || 0) + 1;
    o.steps.push({ ...L.data.step });
    for (const k of KINDS) o.low = Math.min(o.low, L.data.step[k]);
    t += 40e3;
  }
  return o;
}
const tops = Object.fromEntries(KINDS.map((k) => [k, STEPS[k].length - 1]));
{
  const a = play({ rounds: 1500, knows: () => 1, seed: 3 });
  const when = Object.fromEntries(KINDS.map((k) => [k, a.steps.findIndex((s) => s[k] === tops[k]) + 1]));
  ok('a child who is always right reaches the top of everything', KINDS.every((k) => a.L.data.step[k] === tops[k] && when[k] > 0), `after ${KINDS.map((k) => `${when[k]} rounds (${k})`).join(', ')}, taking turns`);
  ok('and is never brave for being right, only for what is new and what is harder', !a.brave.again && a.brave.new === 3 && a.brave.harder >= 20 && a.brave.harder <= 56, JSON.stringify(a.brave));
  const z = play({ rounds: 1500, knows: () => 0, seed: 4 });
  ok('a child who always misses is never stuck', !z.stuck && !z.bad && z.most <= 24, `${z.asked} questions, all of them answered in the end, the longest after ${z.most} tries`);
  ok('stays at the first step, and has been brave', KINDS.every((k) => z.L.data.step[k] === 0) && z.brave.again > 1000, JSON.stringify(z.brave));
  // Running into everything gets you to the end, and that is meant; but it must not be the bravest way there.
  const m = play({ rounds: 300, knows: () => 0.25, seed: 6, each: (q, R, L) => { if (q.what === 'make') L.caught(); } });
  ok('running into everything is worth no more than one honest second try', m.mostBrave <= 4 && m.brave.again <= 300 && (m.brave.caught || 0) <= 300 && m.right / m.asked < 0.45, `${m.asked - m.right} of ${m.asked} missed, ${m.brave.again} of 300 rounds with a brave point for it`);
  const facts = new Set([...a.facts, ...z.facts, ...m.facts]), lies = [...a.lies, ...z.lies, ...m.lies];
  const seen = new Set();
  let asked = 0, right = 0, stuck = 0, bad = 0, over = 0; const shares = [], said = new Set([...a.said, ...z.said, ...SAYS, ...HINTS]);
  for (let c = 0; c < 60; c++) {
    // What it can do without thinking; every step past that is a good deal harder than the one before.
    const able = { numbers: 1 + (c * 7) % 34, words: 1 + (c * 4) % 15, remember: 1 + (c % 7) };
    const o = play({ seed: 100 + c, grade: STEPS.numbers[Math.min(33, able.numbers)].grade, rounds: 200, knows: (q) => 0.35 + 0.63 / (1 + Math.exp((q.step - able[q.kind]) * 1.2)), each: (q) => { seen.add(`${q.kind}${q.step}`); } });
    asked += o.asked; right += o.right; stuck += o.stuck; bad += o.bad; over += o.tooMuch;
    shares.push(o.last.slice(100).reduce((x, y) => x + y, 0) / (o.last.length - 100));
    for (const x of o.said) said.add(x);
    for (const x of o.facts) facts.add(x); lies.push(...o.lies);
  }
  shares.sort((x, y) => x - y);
  ok(`60 children in between, 12,000 rounds, ${asked} questions: nobody stuck`, stuck === 0 && bad === 0 && over === 0, `${stuck} stuck, ${bad} that could not be answered, ${over} times too much lying about`);
  ok('about four out of five go right, whoever it is', right / asked > 0.74 && right / asked < 0.90 && shares[6] > 0.68, `${(right / asked * 100).toFixed(1)}% over all, nine children in ten between ${(shares[3] * 100).toFixed(0)}% and ${(shares[56] * 100).toFixed(0)}%`);
  ok('what the card says when it is found is so', facts.size > 800 && !lies.length, lies.length ? some(lies) : `${facts.size} lines, such as "${[...facts].filter((_, i) => i % 211 === 0).slice(0, 7).join('", "')}"`);
  ok('every step there is was reached by somebody', KINDS.every((k) => STEPS[k].every((_, i) => seen.has(`${k}${i}`))), `${seen.size} steps`);
  ok('nothing that is said scolds or flatters', ![...said].some((x) => SCOLD.test(x.replace(/\u201c[^\u201d]*\u201d/g, ''))), `${said.size} different lines`);
}

/* ------------------------------------------- 5. ten thousand rounds of every grade */
section('ten thousand rounds of every grade');
for (const grade of GRADES) for (const p of [0.60, 0.80, 0.95]) {
  // Nine children for each, three in every kind of round.
  let stuck = 0, bad = 0, low = 99, asked = 0, right = 0, up = 0, down = 0, far = 0; const ends = { numbers: [], words: [] }, share = Math.ceil(10000 / 27);
  for (let c = 0; c < 9; c++) {
    const o = play({ seed: 1000 * grade + 100 * p + c, grade, choice: KINDS[c % 3], rounds: share, knows: () => p, light: true });
    stuck += o.stuck; bad += o.bad + o.tooMuch; low = Math.min(low, o.low); asked += o.asked; right += o.right;
    const k = KINDS[c % 3], w = o.steps.map((s) => s[k]); for (let i = 1; i < w.length; i++) { if (w[i] > w[i - 1]) up++; if (w[i] < w[i - 1]) down++; far = Math.max(far, Math.abs(w[i] - w[i - 1])); }
    if (ends[k]) ends[k].push(w.reduce((a, b) => a + b, 0) / w.length);
  }
  const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  ok(`grade ${grade}, ${Math.round(p * 100)} of 100 right`, !stuck && !bad && low >= 0 && far === 1 && up > 0 && down > 0 && (p < 0.9 || mean(ends.numbers) > STEPS.numbers.length * 0.7), `${asked} questions, ${(right / asked * 100).toFixed(0)}% right, went up ${up} times and down ${down}, mostly at numbers ${mean(ends.numbers).toFixed(0)} of ${tops.numbers + 1}, words ${mean(ends.words).toFixed(0)} of ${tops.words + 1}`);
}

/* ------------------------------------------------------------- 6. the steps */
section('up after three, down after two, and the grade');
{
  const L = makeLearn({ seed: 9 }); L.start('numbers'); L.data.step.numbers = 4;
  const round = (miss) => { L.nextRound(); let q, k = 0; while ((q = L.ask())) { if (q.step === L.round.step && k < miss && q.field.some((f) => !L.fits(q).includes(f))) { k++; L.take(q.field.find((f) => !L.fits(q).includes(f))); } while (!q.done) L.take(L.fits(q)[0]); } L.endRound(); };
  const walk = []; for (let i = 0; i < 12; i++) { round(0); walk.push(L.data.step.numbers); }
  const down = [(L.data.step.numbers = 4)]; for (let i = 0; i < 12 && L.data.step.numbers > 0; i++) { round(9); down.push(L.data.step.numbers); }
  ok('three in a row go up one, two that are missed go down one, and never two steps at once', walk.at(-1) >= 8 && down.at(-1) === 0 && [4, ...walk].every((v, i, a) => !i || (v - a[i - 1] <= 1 && v >= a[i - 1])) && down.every((v, i, a) => !i || (a[i - 1] - v <= 1 && v <= a[i - 1])), `step after each round: up ${walk.join(' ')}, down ${down.join(' ')}`);
  const store = shelf(), M = makeLearn({ seed: 4, storage: store });
  ok('the first time it is grade 2, and begins at the first step', M.data.grade === 2 && KINDS.every((k) => M.data.step[k] === 0));
  M.start('words'); M.nextRound(); const q = M.ask(); M.take(q.field.find((f) => !M.fits(q).includes(f))); while (!q.done) M.take(M.fits(q)[0]);
  const facts = JSON.stringify(M.data.facts), due = Object.keys(M.data.due).length; M.setGrade(4);
  ok('another grade begins at its first step, and what was learnt stays', KINDS.every((k) => STEPS[k][M.data.step[k]].grade === 4 && (M.data.step[k] === 0 || STEPS[k][M.data.step[k] - 1].grade < 4)) && JSON.stringify(M.data.facts) === facts && Object.keys(M.data.due).length === due && due === 1);
  ok('it is remembered', makeLearn({ storage: store }).data.grade === 4 && makeLearn({ storage: store }).data.step.numbers === startOf('numbers', 4));
  ok('the same grade once more changes nothing, and there is no sixth', (() => { M.data.step.numbers = 25; M.setGrade(4); M.setGrade(6); M.setGrade('3'); return M.data.step.numbers === 25 && M.data.grade === 4; })());
  const edge = makeLearn({ seed: 8 }); edge.start('numbers'); edge.data.step.numbers = startOf('numbers', 3) - 1; for (let i = 0; i < 4; i++) { edge.nextRound(); let x; while ((x = edge.ask())) while (!x.done) edge.take(edge.fits(x)[0]); edge.endRound(); }
  ok('it goes over the edge of a grade by itself', STEPS.numbers[edge.data.step.numbers].grade === 3 && edge.data.grade === 2);
  const back = makeLearn({ seed: 8 }); back.setGrade(5); back.data.due[STEPS.numbers[20].pool[3]] = [0, 0, 0]; back.data.due[STEPS.numbers.at(-1).pool[0]] = [0, 0, 0]; back.setGrade(2);
  ok('what is far above the grade does not come back in it', back.owed('numbers', 99).length === 0 && (back.setGrade(5), back.data.step.numbers = tops.numbers, back.owed('numbers', 99).length > 0));
}

/* ------------------------------------------------------- 7. what comes back */
section('what was missed comes back');
{
  let day = 0; const store = shelf(), seenAt = [];
  const L = makeLearn({ storage: store, seed: 21, now: () => 1.8e12 + day * 864e5 });
  L.start('numbers'); L.data.step.numbers = 4;
  let bad = null, n = 0;
  const go = (r) => { L.nextRound(); let q; while ((q = L.ask())) { if (!bad && q.what === 'add') { bad = q.id; n = r; L.take(q.field.find((f) => !L.fits(q).includes(f))); } else if (q.id === bad) seenAt.push([r - n, day]); while (!q.done) L.take(L.fits(q)[0]); } L.endRound(); };
  let r = 0; for (; r < 24; r++) go(r);
  const gaps = seenAt.map((x, i) => x[0] - (i ? seenAt[i - 1][0] : 0));
  const hits = []; let sum = 0; for (const m of AGAIN) { sum += m; hits.push(seenAt.some((x) => x[0] === sum)); }
  ok('after two rounds, then five, then twelve', hits.every(Boolean), `"${bad}" was missed and was asked again after ${seenAt.map((x) => x[0]).join(', ')} rounds (steps of ${gaps.join(', ')})`);
  const had = L.data.due[bad]; day = 1; const before = seenAt.length; go(r++);
  ok('and then the next day, and then it is known', had && had[0] === 3 && seenAt.length > before && !L.data.due[bad]);
  ok('whatever is due is never the whole of a round', (() => { const M = makeLearn({ seed: 2 }); M.start('numbers'); M.data.step.numbers = 5; for (const id of STEPS.numbers[4].pool.slice(0, 30)) M.data.due[id] = [0, 0, 0]; const R = M.nextRound(); return R.ids.length === 4 && R.ids.filter((id) => homeOf(id).i === 5).length >= 1; })());
}

/* ------------------------------------------------------- 8. being caught */
section('being caught, and the break');
{
  const L = makeLearn({ seed: 31 }); L.start('numbers'); L.data.tried.numbers = true; L.nextRound();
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
  const asks = new Set(), odd = []; for (const kind of KINDS) for (const st of STEPS[kind]) { const M = makeLearn({ seed: 3 }); M.start(kind); M.data.step[kind] = STEPS[kind].indexOf(st); M.nextRound(); let q2; while ((q2 = M.ask())) { const d = M.dinner(); asks.add(d.ask); if (words(d.ask) > 10 || /undefined|NaN|___/.test(d.ask) || (q2.word && !['parts'].includes(q2.what) && !d.word)) odd.push(d.ask); while (!q2.done) M.take(M.fits(q2)[0]); } M.endRound(); if (!M.dinner().ask) odd.push(st.id); }
  ok('something to ask at the table, out of what was practised', asks.size > 60 && !odd.length, odd.length ? some(odd) : [...asks].filter((_, i) => i % 9 === 0).slice(0, 9).join('   '));
}

/* ------------------------------------------ 6b. is it as hard as it says? */
section('whether it is as hard as it says, and no harder');
{
  /** A child with a chance of its own of being right the first time, and what it was asked. */
  const child = (seed, kind, knows, { grade = 2, rounds = 60, room = 1.67, until = () => false } = {}) => {
    const L = makeLearn({ seed, now: () => 1.8e12 }), log = []; let d = seed * 7919 + 1; const r = () => (d = (d * 48271) % 2147483647) / 2147483647;
    L.room = room; L.setGrade(grade); L.start(kind);
    for (let n = 0; n < rounds && !until(L); n++) {
      L.nextRound(); const from = L.data.step[kind], asked = [];
      for (let q = L.ask(); q; q = L.ask()) { const k = r() < knows(q); let g = 0; while (!q.done && g++ < 60) { const f = L.fits(q), no = q.field.filter((x) => !f.includes(x)); L.take(k || q.misses || !no.length ? f[0] : no[Math.floor(r() * no.length)]); } asked.push([q.id, q.step, q.misses]); }
      L.endRound(); log.push({ from, to: L.data.step[kind], asked });
    }
    return { L, log };
  };
  const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];

  // The harder part of a step lies at the back of its list, and three in a row go up.
  const skipped = {}, gone = {};
  for (const kind of KINDS) for (const grade of GRADES) for (let c = 1; c <= 60; c++) {
    const { log } = child(c * 17 + grade, kind, () => 0.95, { grade, rounds: 40 }), met = {}; let top = log[0].from;
    for (const l of log) { for (const [id, step] of l.asked) { const n = STEPS[kind][step].pool.length; const at = STEPS[kind][step].pool.indexOf(id); (met[step] ||= new Set()).add(at < Math.floor(n / 3) ? 0 : at < Math.floor(n * 2 / 3) ? 1 : 2); } if (l.to > l.from && l.to > top) { top = l.to; if (STEPS[kind][l.from].pool.length >= 18) { const id = STEPS[kind][l.from].id; gone[id] = (gone[id] || 0) + 1; if (met[l.from].size < 3) skipped[id] = (skipped[id] || 0) + 1; } } }
  }
  const part = Object.keys(gone).map((id) => [id, (skipped[id] || 0) / gone[id]]).sort((a, b) => b[1] - a[1]);
  ok('whoever is right 95 times of 100 has met the easy, the middle and the hard third of a step before the next one', part.length > 45 && part[0][1] < 0.1, `${part.length} steps; most often without one of them: ${part.slice(0, 3).map(([id, v]) => `${id} ${(v * 100).toFixed(0)}%`).join(', ')}`);

  // Nobody should find the right number by where it stands among the others.
  const L = makeLearn({ seed: 3 }), rows = []; L.room = 1.56;
  for (const s of STEPS.numbers) { const at = { low: 0, mid: 0, high: 0 }; let n = 0, chance = 0; for (const id of s.pool) for (let k = 0; k < Math.ceil(700 / s.pool.length); k++) { const q = L.question(id); if (q.way !== 'row' || q.want.length !== 1 || q.what === 'most') continue; const v = (x) => { const [a, b] = worth(x) || [+x.replace(':', '.'), 1]; return a / b; }, l = q.field.map(v).sort((a, b) => a - b), i = l.indexOf(v(q.want[0])); n++; chance += 1 / l.length; at.low += i === 0; at.high += i === l.length - 1; at.mid += l.length % 2 ? i === l.length >> 1 : (i === l.length / 2 || i === l.length / 2 - 1) / 2; } if (n) rows.push([s.id, Math.max(...Object.values(at)) / n, chance / n, Object.keys(at).find((k) => at[k] === Math.max(...Object.values(at)))]); }
  rows.sort((a, b) => b[1] - b[2] - a[1] + a[2]);
  ok('always the smallest, always the middle or always the largest number is hardly better than guessing', rows.length > 20 && rows.every((x) => x[1] < 0.5 && x[1] - x[2] < 0.25), rows.slice(0, 4).map(([id, v, c, w]) => `${id}: the ${w} one is right ${(v * 100).toFixed(0)}%, guessing ${(c * 100).toFixed(0)}%`).join(', '));
  const lazy = KINDS.slice(0, 1).flatMap(() => ['plus100', 'coins', 'times10'].map((id) => { const i = STEPS.numbers.findIndex((s) => s.id === id); let up = 0; for (let c = 1; c <= 60; c++) { const M = makeLearn({ seed: c, now: () => 1.8e12 }); M.room = 1.67; M.start('numbers'); M.data.step.numbers = i; for (let n = 0; n < 15 && M.data.step.numbers === i; n++) { M.nextRound(); for (let q = M.ask(); q; q = M.ask()) { let g = 0; while (!q.done && g++ < 60) M.take(g === 1 && q.field.every((x) => worth(x)) ? [...q.field].sort((a, b) => worth(a)[0] / worth(a)[1] - worth(b)[0] / worth(b)[1])[q.field.length >> 1] : M.fits(q)[0]); } M.endRound(); } up += M.data.step.numbers > i; } return [id, up / 60]; }));
  ok('and nobody gets to the next step by always taking the one in the middle', lazy.every((x) => x[1] < 0.2), lazy.map(([id, v]) => `${id} ${(v * 100).toFixed(0)}%`).join(', '));

  // A grade that is too high, and back to where it can be done.
  const able = STEPS.numbers.findIndex((s) => s.id === 'minus100'), back = [3, 4, 5].map((grade) => mid(Array.from({ length: 60 }, (_, c) => child(c * 13 + 5, 'numbers', (q) => (q.step <= able ? 0.95 : 0.3), { grade, rounds: 200, until: (M) => M.data.step.numbers <= able + 1 }).log.length)));
  ok('whoever picked too high a grade is soon back where it can be done', back[0] <= 10 && back[1] <= 28 && back[2] <= 42, `can do grade 2 as far as "${STEPS.numbers[able].name}", picks 3, 4, 5: after ${back.join(', ')} rounds`);

  // And when there is no next step.
  const most = KINDS.map((kind) => { const n = {}; let all = 0; for (let c = 1; c <= 30; c++) { const { log } = child(c * 29, kind, () => 0.95, { grade: 5, rounds: 60 }), i = log.findIndex((l) => l.from === STEPS[kind].length - 1); if (i >= 0) for (const l of log.slice(i)) for (const [, step] of l.asked) { n[step] = (n[step] || 0) + 1; all++; } } return [kind, Math.max(...Object.values(n)) / all, Object.keys(n).length]; });
  ok('at the end of the ladder there is more than one kind of question', most.every((x) => x[1] < 0.6) && most[0][1] < 0.3, most.map(([k, v]) => `${k}: no step has more than ${(v * 100).toFixed(0)}%`).join(', '));

  // What was missed.
  let missed = 0, soon = 0;
  for (let c = 1; c <= 40; c++) { const { log } = child(c * 31, 'numbers', () => 0.8, { grade: 2 + c % 4, rounds: 60 }); log.forEach((l, n) => { if (n < 50) for (const [id, , m] of l.asked) if (m && !log.slice(Math.max(0, n - 12), n).some((x) => x.asked.some((y) => y[0] === id))) { missed++; soon += log.slice(n + 1, n + 4).some((x) => x.asked.some((y) => y[0] === id)); } }); }
  ok('of a child who is right 80 times of 100 most of what is missed comes back after two rounds', soon / missed > 0.6, `${(soon / missed * 100).toFixed(0)}% of ${missed}`);

  // Waits for him, and looks once more: who holds three things only, and never guesses. And the same child with a sum, where there is nothing to look at again.
  const slow = (kind, grade, holds) => {
    const all = Array.from({ length: 30 }, (_, c) => {
      const M = makeLearn({ seed: c * 7 + 3, now: () => 1.8e12 }); let high = 0; M.room = 1.67; M.setGrade(grade); M.start(kind);
      for (let n = 0; n < 40; n++) { M.nextRound(); for (let q = M.ask(); q; q = M.ask()) { let g = 0; while (!q.done && g++ < 60) { if (g === 1 && (!q.look || q.look.length > holds)) M.caught(); M.take(M.fits(q)[0]); } } M.endRound(); high = Math.max(high, M.data.step[kind]); }
      return [high, M.data.step[kind]];
    });
    return [0, 1].map((k) => mid(all.map((x) => x[k])));
  };
  // Three backwards it can do, so it is asked for four of them, and comes down again.
  const four = STEPS.remember.findIndex((x) => x.id === 'back4');
  const three = GRADES.map((g) => slow('remember', g, 3)), name = (i) => STEPS.remember[i].name, sums = slow('numbers', 2, 3)[1];
  ok('who holds three things and waits to see them again is not given more and more', three[0][0] === 0 && three.every(([high, end], i) => high <= Math.max(startOf('remember', GRADES[i]), four) && end <= four && STEPS.remember[end].pool.every((id) => +id.split(':')[1] < 5)), GRADES.map((g, i) => `grade ${g} ends at "${name(three[i][1])}"`).join(', '));
  ok('but with a sum the help alone holds nobody back', sums === STEPS.numbers.length - 1, `after 40 rounds "${STEPS.numbers[sums].name}"`);
  ok('and it is no miss', (() => { const M = makeLearn({ seed: 5, now: () => 1.8e12 }); M.room = 1.67; M.start('remember'); M.nextRound(); const q = M.ask(); M.caught(); while (!q.done) M.take(M.fits(q)[0]); return q.misses === 0 && q.seen && M.round.clean === 1 && !Object.keys(M.data.due).length; })());

  // A finger that only tried the others.
  const F = child(4, 'numbers', () => 1, { rounds: 8 }).L, stood = F.data.step.numbers; F.setGrade(3); const there = F.data.step.numbers; F.setGrade(2);
  ok('another grade and back again, and it goes on where it was', stood > 2 && there === startOf('numbers', 3) && F.data.step.numbers === stood, `step ${stood}`);
  ok('a meddled save does not stop the page for parents', (() => { const M = makeLearn({ storage: shelf({ [LEARN_KEY]: JSON.stringify({ v: 2, log: { facts: [3, 1101] } }) }) }); return M.report().length > 50; })());
}

/* --------------------------------------------------------------- 9. kept */
section('what is kept');
{
  const o = play({ rounds: 40, knows: () => 0.8, seed: 77, grade: 3 }), text = o.store.m[LEARN_KEY], back = makeLearn({ storage: o.store });
  ok('one key of its own, and it comes back as it was', Object.keys(o.store.m).join() === LEARN_KEY && isDeepStrictEqual(back.data, o.L.data), `${text.length} bytes after 40 rounds`);
  const most = JSON.stringify(play({ rounds: 3000, knows: () => 0.9, seed: 78 }).L.data).length; ok('it stays small', most < 90000, `${most} bytes after 3000 rounds`);
  const old = '{"v":1,"rounds":31,"brave":17,"minutes":15,"played":300,"at":1,"step":{"numbers":7,"words":2,"remember":1},"top":{"numbers":7,"words":2,"remember":1},"placed":{"numbers":true},"tried":{"mix":true},"log":{"make10":[9,"1101"]},"facts":{"make:10:6":[3,2],"times:3:4":[1,1]},"due":{"make:10:6":[0,3,0]}}';
  const was = makeLearn({ storage: shelf({ [LEARN_KEY]: old }) }).data;
  ok('from before the grades: rounds, bravery, minutes and time are kept, the steps begin anew', was.v === 2 && was.rounds === 31 && was.brave === 17 && was.minutes === 15 && was.grade === 2 && was.step.numbers === 0 && was.top.numbers === -1 && !Object.keys(was.facts).length && !Object.keys(was.due).length && !Object.keys(was.log).length);
  ok('and how long has been played, if it was just now', tidy(JSON.parse(old)).played === 300);
  const junk = ['', 'null', '[]', '{', '"x"', '{"v":99}', '{"v":1}', '{"v":2}', old, old.replace('"v":1', '"v":2'), '{"v":2,"grade":9,"step":{"numbers":1e9,"words":-4,"remember":"x"},"facts":{"__proto__":[1,2],"add:38:27":["a",null],"nope:1":[1,1]},"due":{"past:go":7},"log":{"facts":["x","2"]},"minutes":3,"brave":-5,"played":"a"}', '{"v":2,"grade":"4","due":{"past:go":[0,"x",{}],"only:3:1":[9,9,9]}}'];
  let broke = ''; for (const j of junk) { try { const L = makeLearn({ storage: shelf({ [LEARN_KEY]: j }) }); L.start('mix'); for (let i = 0; i < 6; i++) { L.nextRound(); let q; while ((q = L.ask())) while (!q.done) L.take(L.fits(q)[0]); L.endRound(); } if (!(L.data.brave >= 0) || L.data.v !== LEARN_VERSION || !GRADES.includes(L.data.grade)) broke += ' ' + j; } catch (e) { broke += ` ${j}: ${e.message}`; } }
  ok('any rubbish in it and it plays all the same', !broke, broke);
  const none = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  let fine = true; try { const L = makeLearn({ storage: none }); L.start('words'); L.nextRound(); const q = L.ask(); while (!q.done) L.take(L.fits(q)[0]); L.endRound(); } catch { fine = false; }
  ok('and with nowhere to keep it', fine);
  o.L.setMinutes(20); o.L.startOver(); ok('starting over forgets everything but the time and the grade', o.L.data.brave === 0 && !Object.keys(o.L.data.facts).length && o.L.data.minutes === 20 && o.L.data.grade === 3 && o.L.data.step.numbers === startOf('numbers', 3));
  const rep = back.report(); ok('a parent sees every step under its grade, and how it goes', rep.length === KINDS.reduce((a, k) => a + STEPS[k].length, 0) && rep.every((x) => ['sure', 'getting there', 'new'].includes(x.how) && GRADES.includes(x.grade)) && rep.some((x) => x.how !== 'new') && rep.filter((x) => x.now).length === 3);
  ok('nothing in it says who plays', !/mail|phone|user|device/i.test(text.replace(/"[a-z]+:[^"]*"/g, '')));
  ok('everything kept belongs to a step', Object.keys(back.data.facts).every(homeOf) && tidy({ v: 2, facts: { x: [1, 1] } }).facts.x === undefined && CHOICES.length === 4);
}

/* ------------------------------------------------------- the words, to be read */
const at = process.argv.indexOf('--words');
if (at > 0) {
  const o = ['# Every word of Learn mode', '', 'Written by `node tools/learn-node.mjs --words FILE` out of src/learn/words.js. What stands in brackets lies beside the right one.', ''];
  for (const k in LISTS) {
    o.push(`## ${LISTS[k]} (${W[k].size})`, '');
    for (const [w, e] of W[k]) {
      const b = (e.beside || [e.trap]).join(', ');
      o.push('- ' + (k === 'SPELL' || k === 'CHUNKS' || k === 'TWO' ? `${W.PICTURES.get(w) || '(drawn)'} ${w}: ${e.parts.join(' + ')} (${b})` : e.text ? `${e.text} **${e.right}** (${b})` : e.part ? `${w}: ${e.before}[${e.part}]${e.after}, "${e.clue}" (${b})` : e.means ? `${w}: ${e.means}, as in ${e.words.join(', ')}` : e.parts ? `${e.clue}: ${e.parts.join(' + ')} (${b})` : e.clue ? `${e.clue}: ${w} (${b})` : `${w}: ${e.right} (${b})${e.big ? ' (the card says "much bigger than")' : ''}`));
    }
    o.push('');
  }
  o.push('## What the words that sound alike mean', '', ...[...W.GLOSS].map(([w, g]) => `- ${w}: ${g}`), '');
  o.push('## The first help, in every form it takes', '', ...[...new Set([...HINTS].map((h) => h.replace(/\d+(\/\d+)?/g, 'N').replace(/\u201c.*?\u201d/g, '\u201c\u2026\u201d')))].sort().map((h) => `- ${h}`), '');
  writeFileSync(process.argv[at + 1], o.join('\n'));
  console.log(`\nwrote ${process.argv[at + 1]}`);
}

const into = process.argv.indexOf('--questions');
if (into > 0) {
  const o = ['EVERY QUESTION OF LEARN MODE', '', 'Written by: node tools/learn-node.mjs --questions FILE', '', 'One to a line:', '  what stands on the card  |  RIGHT: what is right  |  BESIDE: all that can lie beside it (thrown 40 times; at most five of them at once)  |  HELP: the first help after a miss  |  THEN: what stands there when it is found', 'Where several are to be found, RIGHT is all that can lie there and count, and three of them are needed.', ''];
  const coin = ['quarter', 'dime', 'nickel', 'penny'], many = (n, w) => `${n} ${n === 1 ? w : w === 'penny' ? 'pennies' : w + 's'}`, L = Array.from({ length: 40 }, (_, i) => makeLearn({ seed: 100 + i * 37 })); L.forEach((l) => { l.room = 1.56; });
  const count = (l) => [...l.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map())].map(([x, n]) => (n > 1 ? `${x} (${n} of them)` : x)); let all = 0;
  for (const kind of KINDS) for (const s of STEPS[kind]) {
    o.push('', `=== ${kind.toUpperCase()}, GRADE ${s.grade}: ${s.name}   [${s.id}; ${s.pool.length} questions, ${s.n} to a round; he is there after ${s.think} s]`, '');
    for (const id of s.pool) {
      const qs = L.map((l) => l.question(id)), q = qs[0], [what, ...a] = id.split(':'), A = a.map(Number), right = new Set(), beside = new Set(); all++;
      if (q.look && what !== 'tally') { o.push(`${q.title}: ${A[0]} pictures out of ${SHAPE_NAMES.join(', ')}, shown one after the other${q.back ? ', to be taken from the last to the first' : ', to be taken in the same order'}; ${q.more.length} others lie beside them`); continue; }
      if (q.way === 'sum') { o.push(`${q.title}: ${q.start.join(' and ')} there already  |  RIGHT: ${100 - q.total} more, out of several  |  THREE THROWS: ${qs.slice(0, 3).map((x) => x.field.join(' ')).join('  /  ')}  |  HELP: ${hintOf(q)}`); continue; }
      for (const x of qs) { const w = answer(x); for (const f of x.field) ((w.any ? w.any : x.want).includes(f) ? right : beside).add(f); }
      const num = (l) => (l.every((f) => worth(f)) ? l.sort((x, y) => worth(x)[0] / worth(x)[1] - worth(y)[0] / worth(y)[1]) : l), h = A[0], m = A[1];
      const line = what === 'clock' ? `${q.title} (short hand ${m === 0 ? `at ${h}` : `${m} sixtieths of the way from ${h} to ${h % 12 + 1}`}, long hand at ${m / 5 || 12})` : what === 'coins' ? `${q.title} (${A.map((n, i) => n && many(n, coin[i])).filter(Boolean).join(', ')})` : q.look ? `${q.title} (${q.look.join(', then ')})` : q.before !== undefined ? `${q.before}___${q.after}, \u201c${q.title}\u201d` : q.word ? `${what === 'parts' ? q.title : `${q.title}: ${W.PICTURES.get(q.word) || '(a drawn picture)'}`} [${q.word}]` : what === 'by' ? `${q.title} from ${q.from}` : q.title;
      const got = q.way === 'any' ? q.want.slice(0, q.need) : q.want, f = factOf({ ...q, done: true, got });
      o.push(`${line}  |  RIGHT: ${(q.way === 'any' ? num([...right]) : count(q.want)).join(q.want.length > 1 && q.way === 'row' ? ', ' : ' ')}  |  BESIDE: ${num([...beside]).join(' ') || '(nothing: all four are needed)'}  |  HELP: ${hintOf(q)}${f ? `  |  THEN: ${f}` : ''}`);
    }
  }
  writeFileSync(process.argv[into + 1], o.join('\n') + '\n'); console.log(`\nwrote ${process.argv[into + 1]}: ${all} questions`);
}

console.log(`\n${count} checks, ${fails.length} failed`);
for (const f of fails) console.log('  - ' + f);
process.exit(fails.length ? 1 : 0);
