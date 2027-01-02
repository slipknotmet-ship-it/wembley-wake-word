import { svgOf } from '../learn/glyphs.js';
import { GLOSS, ROOTS } from '../learn/words.js';
import { factOf, hintOf, rootOf, tied, easy } from '../learn/steps.js';
import { pictureOf } from './learnPictures.js';

/**
 * ui/learnHelp.js - the card at the top of the screen in Learn mode.
 *
 * What is asked, and what helps with it. As long as nothing has been missed the card
 * shows the question and what belongs to it: the clock, the coins, the line the numbers
 * live on, left to right. After a miss it says in a few words which step that was, and
 * after another one it draws that step: the jumps to the next ten, the blocks, the bar
 * cut into pieces, the minutes round the clock. And when it has been found, what is so
 * stands there.
 *
 * Only text in here, no DOM, so that tools/learn-node.mjs can count the coins and
 * measure the hands of the clock.
 */
export const PRE = 'emln';
export const INK = '#16233f', PAPER = '#f3efe4';
const BONE = '#ece7de', AMBER = '#e0ab62', RED = '#d9573c', BLUE = '#3f8fca', FAINT = 'rgba(22,35,63,.13)';
/** The box every letter of a word is drawn in, so that they stand on one line: bottom and top. */
const LINE = [-0.34, 1.02];
const MINUS = '\u2212', TIMES = '\u00d7';
const n2 = (v) => +v.toFixed(2);
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const glyph = (s, size = 30, ink = INK, line = true) => svgOf(s, { size, ink, paper: PAPER, box: line ? LINE : null });

/** A line of words, with fractions one over the other, a box where something is missing, and a gap that can be seen. */
const over = (a, b) => `<span class="${PRE}-frac"><i>${a}</i><i>${b}</i></span>`;
export const write = (s) => s.replace(/(\d+|\?)\/(\d+|\?)/g, (_, a, b) => over(a === '?' ? `<u>?</u>` : a, b)).replace(/(^|[ =>])\?(?=$| )/g, '$1<u>?</u>').replace(/___/g, '<u class="emln-gap"></u>');

/* --------------------------------------------------------- the number line */
/**
 * A line from `a` to `b`, left to right. `marks` are [value, text, how]: how is 'on'
 * for what is there or has been found, 'ask' for the one that is wanted, '' for plain.
 * `full` paints it from the left end as far as that; `jumps` are [from, to, text].
 */
export function numberLine(a, b, step, marks, { full = null, jumps = [], big = 5, wide: all = 340 } = {}) {
  const X = (v) => 18 + ((v - a) / (b - a)) * (all - 36), wide = (t) => Math.max(13, String(t).length * 4.6 + 5), up = jumps.some((j) => j[2]) ? 8 : 0;
  let s = `<path d="M8 22H${all - 8}" stroke="${BONE}" stroke-width="3" stroke-linecap="round" opacity=".5"/>`;
  if (full !== null && full > a) s += `<path d="M${n2(X(a))} 22H${n2(X(Math.min(full, b)))}" stroke="${AMBER}" stroke-width="7" stroke-linecap="round"/>`;
  for (let i = 0, v = a; v <= b + 1e-6; v = a + ++i * step) s += `<path d="M${n2(X(v))} 16v12" stroke="${BONE}" stroke-width="${i % big === 0 ? 3 : 2}" stroke-linecap="round" opacity=".6"/>`;
  for (const [from, to, text] of jumps) {
    const p = X(from), q = X(to), m = (p + q) / 2, h = text ? 1 : Math.max(-2, 15 - Math.abs(q - p) * 0.9);
    s += `<path d="M${n2(p)} 15Q${n2(m)} ${n2(h - 7)} ${n2(q)} 15" fill="none" stroke="${AMBER}" stroke-width="2.5"/><path d="M${n2(q - Math.sign(q - p) * 5 - 2)} ${n2(9)}L${n2(q)} 15l${n2(-Math.sign(q - p) * 7)} 1" fill="none" stroke="${AMBER}" stroke-width="2"/>`;
    if (text) s += `<text x="${n2(m)}" y="-1" style="fill:${AMBER};font-size:14px">${text}</text>`;
  }
  const asked = marks.filter((m) => m[2] === 'ask'), there = marks.filter((m) => m[2] === 'on');
  // What hangs right under a number that stands there would only be in its way, unless a jump
  // ends there; and under the one that is asked for it would be the answer.
  const first = [...marks.filter((m) => !m[2] && m[1] !== '' && !asked.some((t) => Math.abs(X(t[0]) - X(m[0])) < 2) && !there.some((t) => Math.abs(X(t[0]) - X(m[0])) < (jumps.some((j) => j[0] === m[0] || j[1] === m[0]) ? 2 : 19))), ...there];
  for (const [v, text, how] of [...first, ...asked]) {
    const x = n2(X(v)), w = wide(text);
    if (how === 'ask') s += `<circle cx="${x}" cy="22" r="11" fill="#2a2d31" stroke="${AMBER}" stroke-width="3"/><text x="${x}" y="27.5">?</text>`;
    else if (how === 'on') s += `<rect x="${n2(x - w)}" y="9.5" width="${n2(w * 2)}" height="25" rx="12.5" fill="${PAPER}"/><text x="${x}" y="27" style="fill:${INK}">${text}</text>`;
    else s += `<text x="${x}" y="45" opacity=".85">${text}</text>`;
  }
  const top = jumps.length ? up + 6 : -5, low = marks.some((m) => !m[2] && m[1] !== '') ? 48 : 36;
  return `<svg class="${PRE}-line" viewBox="0 ${-top} ${all} ${low + top}">${s}</svg>`;
}
/** The jumps somebody makes who adds or takes away in his head: hundreds, tens, then the ones. */
function leaps(from, by, sign) {
  const o = []; let at = from;
  for (const u of [100, 10, 1]) { const k = Math.floor(by / u) % 10 * u; if (!k) continue; o.push([at, at + sign * k, `${sign > 0 ? '+' : MINUS}${k}`]); at += sign * k; }
  return o;
}
/**
 * A line drawn by hand, as in school: only the places where one stops, and a jump of a
 * hundred is longer than one of ten, but not ten times, or the last ones would lie on top
 * of each other. Left is still less and right is still more.
 */
function leapLine(jumps, how) {
  const width = (j) => { const d = Math.abs(j[1] - j[0]); return d >= 100 ? 3 : d >= 10 ? 2.2 : 1.5; }, back = jumps[0][1] < jumps[0][0], all = jumps.reduce((a, j) => a + width(j), 0);
  const at = [0]; for (const j of jumps) at.push(at.at(-1) + width(j) * (back ? -1 : 1)); const lo = Math.min(...at), stops = [jumps[0][0], ...jumps.map((j) => j[1])];
  const e = all * 0.07; return numberLine(lo - e, lo + all + e, all * 3, stops.map((v, i) => [at[i], ...(how(v, i, i === stops.length - 1) || [v, ''])]), { jumps: jumps.map((j, i) => [at[i], at[i + 1], j[2]]) });
}

/* ------------------------------------------------------------ the pictures */
const panel = (w, h, body, cls = '') => `<svg class="${PRE}-draw ${cls}" viewBox="0 0 ${n2(w)} ${n2(h)}" width="${n2(w)}" height="${n2(h)}">${body}</svg>`;
const text = (x, y, s, size, fill = INK, more = '') => `<text x="${n2(x)}" y="${n2(y)}" font-size="${size}" font-weight="700" text-anchor="middle" fill="${fill}" ${more}>${s}</text>`;

/** A clock as it hangs in a classroom. `marks` are the minutes round it, in fives. */
export function clockFace(h, m, { marks = false } = {}) {
  const R = 50, hour = (h % 12) * 30 + m * 0.5, minute = m * 6, at = (a, r) => [Math.sin(a * Math.PI / 180) * r, -Math.cos(a * Math.PI / 180) * r];
  let s = `<circle r="${R}" fill="${marks ? '#2b3a5c' : '#8b8f8e'}"/><circle r="${marks ? 39 : 46}" fill="${PAPER}"/>`;
  for (let i = 0; i < 60; i++) { const five = i % 5 === 0, r = marks ? 38 : 45, [x, y] = at(i * 6, r), [u, v] = at(i * 6, r - (five ? 5 : 2.6)); if (five || !marks) s += `<path d="M${n2(x)} ${n2(y)}L${n2(u)} ${n2(v)}" stroke="${INK}" stroke-width="${five ? 1.8 : 0.8}"/>`; }
  for (let i = 1; i <= 12; i++) { const [x, y] = at(i * 30, marks ? 27.5 : 34); s += text(x, y + 4, i, marks ? 9.5 : 12); if (marks) { const [u, v] = at(i * 30, 44.6); s += text(u, v + 3, String(i * 5 % 60).padStart(2, '0'), 8.2, '#ffd79a'); } }
  s += `<path data-hand="hour" d="M0 5V-${marks ? 17 : 22}" stroke="${INK}" stroke-width="5.5" stroke-linecap="round" transform="rotate(${n2(hour)})"/>`;
  s += `<path data-hand="minute" d="M0 7V-${marks ? 34 : 39}" stroke="${RED}" stroke-width="3.4" stroke-linecap="round" transform="rotate(${n2(minute)})"/><circle r="4" fill="${INK}"/>`;
  return `<svg class="${PRE}-clock" viewBox="-50 -50 100 100">${s}</svg>`;
}

/** Coins of our own, as large beside each other as the real ones are, with what they are worth on them. */
const COIN = { 25: [25, '#c9cdd0', '#8f959a', '#f2f4f5'], 10: [18.5, '#cfd3d6', '#979da2', '#f6f8f9'], 5: [22, '#c3bfb4', '#8d887b', '#eeeade'], 1: [19.5, '#cd8a58', '#8e5630', '#f0bb90'] };
export function coinRow(counts, { sums = false } = {}) {
  const all = [25, 10, 5, 1].flatMap((v, i) => Array(counts[i]).fill(v)); let x = 2, s = '', total = 0;
  all.forEach((v, i) => {
    const [r, face, edge, light] = COIN[v]; x += r; total += v;
    s += `<g data-coin="${v}"><circle cx="${n2(x)}" cy="27" r="${r}" fill="${edge}"/><circle cx="${n2(x)}" cy="27" r="${n2(r - 1.6)}" fill="${face}"/><circle cx="${n2(x)}" cy="27" r="${n2(r - 4.2)}" fill="none" stroke="${edge}" stroke-width="1"/><path d="M${n2(x - r * 0.62)} ${n2(27 - r * 0.42)}A${n2(r * 0.76)} ${n2(r * 0.76)} 0 0 1 ${n2(x)} ${n2(27 - r * 0.76)}" fill="none" stroke="${light}" stroke-width="2" stroke-linecap="round"/>${text(x, 27 + r * 0.33, v, n2(r * 0.95), '#2a2320')}</g>`;
    if (sums) s += text(x, 66, i === all.length - 1 ? '?' : total, 15, i === all.length - 1 ? AMBER : BONE);
    x += r + 3;
  });
  return panel(x, sums ? 70 : 54, s);
}

/** A bar cut into `d` equal pieces, the first `a` of them one colour and the next `b` another. `word` is written into every piece. */
export function bar(d, a = 0, b = 0, { w = 210, h = 26, word = '', gone = 0 } = {}) {
  const k = (w - 4) / d;
  return list(d, (i) => `<rect data-piece="${i < a ? 'a' : i < a + b ? 'b' : ''}" x="${n2(2 + i * k)}" y="2" width="${n2(k)}" height="${h - 4}" fill="${i < a - gone ? RED : i < a ? '#e9b6a6' : i < a + b ? BLUE : '#fbf9f2'}" stroke="${INK}" stroke-width="1.6"/>${word ? text(2 + (i + 0.5) * k, h / 2 + 5, word, 14, i < a ? '#fff' : INK) : ''}`).join('');
}
const bars = (rows, w = 210) => panel(w, rows.length * 30 - 4, rows.map((r, i) => `<g transform="translate(0 ${i * 30})">${r}</g>`).join(''));
/** Three to choose from, side by side: the fraction and its bar. */
const compare = (rows) => `<div class="${PRE}-three3">${rows.map((f) => { const [a, d] = f.split('/').map(Number); return `<span>${over(a, d)}${panel(84, 26, bar(d, a, 0, { w: 84 }))}</span>`; }).join('')}</div>`;

/** A floor of `a` rows of `b`. `sums` writes at the end of every row how many it is so far. */
export function squares(a, b, { sums = false, max = 78 } = {}) {
  const c = Math.min(15, Math.floor(max / a), Math.floor(150 / b)), side = sums ? 30 : 0;
  return panel(b * c + 2 + side, a * c + 2, list(a * b, (i) => `<rect data-square="" x="${1 + (i % b) * c}" y="${1 + Math.floor(i / b) * c}" width="${c}" height="${c}" fill="${(Math.floor(i / b) + i % b) % 2 ? '#dfe9ef' : '#9cc4de'}" stroke="${INK}" stroke-width="1.1"/>`).join('')
    + (sums ? list(a, (i) => text(b * c + 17, (i + 0.5) * c + 5, i === a - 1 ? '?' : (i + 1) * b, Math.min(14, c), i === a - 1 ? AMBER : BONE)).join('') : ''));
}
/** Ten times ten little squares, so many of them filled. */
const hundred = (parts, c = 7) => { const of = parts.flatMap((v, k) => Array(v).fill(k % 2)); return panel(c * 10 + 4, c * 10 + 4, `<rect width="${c * 10 + 4}" height="${c * 10 + 4}" rx="4" fill="${PAPER}"/>` + list(100, (i) => `<rect x="${2 + (i % 10) * c}" y="${2 + Math.floor(i / 10) * c}" width="${c - 0.8}" height="${c - 0.8}" rx="1" fill="${i < of.length ? (of[i] ? BLUE : RED) : FAINT}"/>`).join('')); };

/** Blocks as they lie in a classroom: plates of a hundred, rods of ten, and ones. */
function blocks(h, t, o) {
  let x = 0, s = ''; const c = 4.2;
  for (let i = 0; i < h; i++) { s += `<rect x="${n2(x)}" y="${i % 2 ? 4 : 0}" width="42" height="42" fill="#6fae7f" stroke="#23492f" stroke-width="1.4"/><path d="${list(9, (k) => `M${n2(x + (k + 1) * c)} ${i % 2 ? 4 : 0}v42M${n2(x)} ${n2((k + 1) * c + (i % 2 ? 4 : 0))}h42`).join('')}" stroke="#23492f" stroke-width=".4" opacity=".7"/>`; x += i === h - 1 ? 47 : h > 5 ? 11 : 16; }
  for (let i = 0; i < t; i++) { s += `<rect x="${n2(x)}" y="2" width="6" height="42" fill="${BLUE}" stroke="#173a57" stroke-width="1.2"/>`; x += 8; } if (t) x += 5;
  for (let i = 0; i < o; i++) s += `<rect x="${n2(x + Math.floor(i / 5) * 9)}" y="${n2(37 - (i % 5) * 8.7)}" width="7" height="7" fill="${RED}" stroke="#5f2013" stroke-width="1.1"/>`;
  return panel(x + (o ? 20 : 0), 48, s);
}

/** A box of cubes, `a` wide, `b` deep and `c` high. `layer` lifts the lowest one out in another colour. */
export function cubes(a, b, c, { layer = false } = {}) {
  const u = Math.min(17, 74 / (c + b * 0.5), 120 / (a + b * 0.55)), dx = u * 0.5, dy = -u * 0.42, W = a * u + b * dx + 4, H = c * u - b * dy + 4, P = (x, y, z) => `${n2(2 + x * u + z * dx)} ${n2(H - 2 - y * u + z * dy)}`;
  const quad = (p, f) => `<path d="M${p.join('L')}Z" fill="${f}" stroke="${INK}" stroke-width="1"/>`; let s = '';
  for (let y = 0; y < c; y++) for (let x = 0; x < a; x++) s += quad([P(x, y, 0), P(x + 1, y, 0), P(x + 1, y + 1, 0), P(x, y + 1, 0)], layer && y === 0 ? '#e58a6c' : '#8fbfe0');
  for (let y = 0; y < c; y++) for (let z = 0; z < b; z++) s += quad([P(a, y, z), P(a, y, z + 1), P(a, y + 1, z + 1), P(a, y + 1, z)], layer && y === 0 ? '#b5563c' : '#4f88b0');
  for (let z = 0; z < b; z++) for (let x = 0; x < a; x++) s += quad([P(x, c, z), P(x + 1, c, z), P(x + 1, c, z + 1), P(x, c, z + 1)], '#d3e8f5');
  return panel(W, H, s);
}
/** A times b in two parts that are easy: a box cut where the ten ends. */
const split = (parts) => `<div class="${PRE}-split">${parts.map(([t, v, w]) => `<span style="flex:${w}"><small>${t}</small>${v}</span>`).join('<b>+</b>')}</div>`;
/** One under the other, dot under dot. */
const column = (x, y, op) => { const cells = (s) => { const [w, f] = s.split('.'); return [w.padStart(2, ' '), '.', f.padEnd(2, ' ')].join('').split('').map((c) => `<i>${c === ' ' ? '' : c}</i>`).join(''); }; return `<div class="${PRE}-column"><span><i></i>${cells(x)}</span><span><i>${op}</i>${cells(y)}</span></div>`; };
/** What every figure is worth before it moves. */
const places = (x, by, up) => { const [w, f = ''] = x.split('.'), d = [...w.padStart(3, ' ').slice(-3), ...f.padEnd(2, ' ')]; return `<div class="${PRE}-places"><span>${['100', '10', '1', '.1', '.01'].map((t, i) => `<i><small>${t}</small>${d[i].trim() || '&nbsp;'}</i>`).join('')}</span><b>${up ? '\u2190' : '\u2192'} ${by === 10 ? 1 : 2}</b></div>`; };

/**
 * A word with its letters there and a short line for every one that has to be found: "box__",
 * "f__t". What stays of the first word stands there, and as much more as it takes so that
 * nothing that lies beside it would go in as well.
 */
export function blanks(from, to, others = []) {
  let p = 0, e = 0; while (p < from.length && from[p] === to[p]) p++;
  while (e < Math.min(from.length, to.length) - p && from.at(-1 - e) === to.at(-1 - e)) e++;
  const show = [...to].map((_, i) => i < Math.max(1, p) || i >= to.length - e);
  if (show.every(Boolean)) show[Math.max(1, p - 1)] = false;         // feed, fed: all of it was there before
  for (const o of others) { const at = [...to].findIndex((c, i) => o[i] !== c); if (o.length === to.length && ![...to].some((c, i) => show[i] && o[i] !== c)) show[at] = true; }
  if (show.every(Boolean)) show[to.length - 1] = false;              // swam beside swum: the a tells, so the end is left to find
  return [...to].map((c, i) => (show[i] ? c : '_'));
}

/* ------------------------------------------------------------- the card itself */
/** The card for a question, as it stands now. */
export function cardOf(q, { look = false, peek = false, say = '', show = 0 } = {}) {
  const [what, ...s] = q.id.split(':'), [A, B, C] = s.map(Number), got = q.got.length, done = q.done, r = q.want[0], R = +r, help = !done && q.hint >= 2;
  // Once it is found the card says what is so, and not any more what was asked. What there is to say
  // stands for a moment under the question where there is room, because he is on his way and the
  // question is still what matters, and else in its place.
  const pill = say && !done ? `<div class="${PRE}-say">${write(say)}</div>` : '';
  const ask = (t, cls = '') => `<div class="${PRE}-title ${cls ? `${PRE}-${cls}` : ''}${/\d\//.test(t) ? ` ${PRE}-high` : ''}">${write(t)}</div>`, title = (t, cls) => pill || ask(t, cls);
  const head = (done && factOf(q)) || q.title, main = (...x) => `<div class="${PRE}-main">${x.join('')}</div>`;
  const size = (t) => (/[+=\u2212\u00d7\u00f7]/.test(t) && t.replace(/\/\d+/g, '').length < 17 ? 'sum' : t.length > 24 ? 'small' : '');
  /** The line under the title: what belongs to the question, or after a miss a few words, or after two of them a picture of it. */
  const card = (plain, drawn, left = '') => left + main(ask(head, size(head)), pill || (!done && q.hint === 1) ? pill || `<div class="${PRE}-hint">${write(hintOf(q))}</div>` : help && drawn ? drawn : plain);
  /** The same with the drawing beside it, where the title is high or the drawing is, and both stay. */
  const beside = (plain, drawn, sub = '') => (q.dress.sort === 'tall' ? ask(head, size(head)) + main(help && drawn ? drawn : plain, pill || (!done && q.hint ? note(hintOf(q)) : '')) : main(ask(head, size(head)), pill ? pill : !done && q.hint ? `<div class="${PRE}-hint">${write(hintOf(q))}</div>` : sub) + (help && drawn ? drawn : plain));
  const note = (t) => `<div class="${PRE}-hint">${write(t)}</div>`, hint = (t = hintOf(q)) => pill || (!done && q.hint ? note(t) : '');
  /** Jumps, with the first number there and a question at the last. */
  const jump = (from, by, sg) => leapLine(leaps(from, by, sg), (v, i, last) => (last ? ['', 'ask'] : i ? null : [v, 'on']));
  /** From one to the other, with the last jump left to find. */
  const gap = (from, to) => { const l = leaps(from, to - from, 1); l[l.length - 1][2] = '?'; return leapLine(l, (v, i, last) => (last || !i ? [v, 'on'] : null)); };
  const ends = (top) => [[0, 0, ''], [top / 2, top / 2, ''], [top, top, '']], chips = (l, cls = '', gap = '') => `<div class="${PRE}-chips">${l.map(([t, how]) => `<div class="${PRE}-chip ${cls} ${how ? how.split(' ').map((c) => `${PRE}-${c}`).join(' ') : ''}">${t}</div>`).join(gap)}</div>`;
  const slots = (n, f) => chips([...q.got.map((v, i) => [glyph(v, 28), i === got - 1 ? 'new' : '']), ...list(n - got, (i) => ['', `empty${i ? '' : ' here'}`])], '', f ? `<em>${f}</em>` : '');
  /** A slot with the word in it once it is found, and after two misses the letter it begins with. */
  const word = () => chips([done ? [glyph(r, 27), 'new'] : help ? [glyph(r[0], 27, 'rgba(236,231,222,.5)') + `<s style="width:${n2(r.length * 7)}px"></s>`, 'empty here'] : ['<s style="width:74px"></s>', 'empty here']]);

  switch (what) {
    case 'add': case 'take': {
      const sg = what === 'add' ? 1 : -1, v = A + sg * B;
      if (A <= 20 && v <= 20) {
        const ten = (A < 10 && v > 10) || (A > 10 && v < 10) ? [[A, 10, `${sg > 0 ? '+' : MINUS}${Math.abs(10 - A)}`], [10, v, `${sg > 0 ? '+' : MINUS}${Math.abs(v - 10)}`]] : [[A, v, `${sg > 0 ? '+' : MINUS}${B}`]];
        const m = [[0, 0, ''], [10, 10, ''], [20, 20, ''], [A, A, 'on']];
        return card(numberLine(0, 20, 1, done ? [...m, [v, v, 'on']] : m), numberLine(0, 20, 1, [...m, [v, '', 'ask']], { jumps: ten }));
      }
      const top = Math.max(A, v) > 100 ? 1000 : 100;
      return card(numberLine(0, top, top / 10, done ? [...ends(top), [v, v, 'on']] : [...ends(top), [A, A, 'on']]), jump(A, B, sg));
    }
    case 'make': { const parts = [...q.start, ...q.got.map(Number)], t = q.total, up = Math.floor(t / 10) * 10 + 10; return card(numberLine(0, 100, 10, [[0, 0, ''], [100, 100, done ? 'on' : ''], ...(done ? [] : [[t, t, 'on']])], { full: t }), leapLine(up < 100 ? [[t, up, `+${up - t}`], [up, 100, '?']] : [[t, 100, '?']], (v, i, last) => (last || !i ? [v, 'on'] : null)), hundred(parts)); }
    case 'built': return card(numberLine(0, 1000, 100, [...ends(1000), ...(done ? [[R, R, 'on']] : [])]), blocks(A, B, C));
    case 'shift': return card(numberLine(0, 1000, 100, [...ends(1000), [A, A, done ? '' : 'on'], ...(done ? [[R, R, 'on']] : [])].filter((m) => m[2] || m[0] % 500 === 0)), jump(A, Math.abs(B), Math.sign(B)));
    case 'by': { const v = list(4, (i) => B + i * A); return card(numberLine(B, B + 4 * A, A, v.slice(0, got + 1).map((x) => [x, x, 'on']).concat(done ? [] : [[v[got + 1], '', 'ask']])), numberLine(B, B + 4 * A, A, v.slice(0, got + 1).map((x) => [x, x, 'on']).concat([[v[got + 1], '', 'ask']]), { jumps: list(got + 1, (i) => [v[i], v[i + 1], `+${A}`]) })); }
    case 'gapplus': return card(numberLine(0, 100, 10, [...ends(100), [A, A, 'on'], [B, B, 'on']].filter((m) => m[2] || ![A, B].some((v) => Math.abs(v - m[0]) < 9))), gap(A, B));
    case 'gapfrom': return card(numberLine(0, 100, 10, [...ends(100), [A, A, 'on'], [B, B, 'on']].filter((m) => m[2] || ![A, B].some((v) => Math.abs(v - m[0]) < 9))), gap(B, A));
    case 'gaptake': return card(numberLine(0, 100, 10, [...ends(100), [B, B, 'on'], ...(done ? [[R, R, 'on']] : [])].filter((m) => m[2] || Math.abs(B - m[0]) > 8)), jump(B, A, 1));
    case 'order': return main(title(!done && q.hint ? hintOf(q) : q.title), chips(list(4, (i) => (i < got ? [glyph(q.got[i], 28), i === got - 1 ? 'new' : ''] : [i === got && q.hint >= 2 ? glyph(q.want[i], 28, 'rgba(236,231,222,.5)') : '<s style="width:38px"></s>', `empty${i === got ? ' here' : ''}`])), '', '<em>&lt;</em>'));
    case 'clock': return `<div class="${PRE}-hang">${clockFace(A, B, { marks: q.hint >= 2 && !done })}</div>` + main(ask(head, done ? 'sum' : ''), done ? '' : pill ? pill : q.hint ? `<div class="${PRE}-hint">${hintOf(q).replace('. ', '.<br>')}</div>` : `<div class="${PRE}-hint">Short hand first</div>`);
    case 'coins': return main(title(!done && q.hint ? hintOf(q) : head, done ? 'sum' : q.hint ? 'small' : ''), coinRow(s.map(Number), { sums: help }));

    case 'groups': case 'again': case 'times': {
      const [a, b] = [A, B], p = a * b;
      if (a <= 10 && b <= 10) {
        const small = a <= 5 && b <= 5, d = Math.min(15, Math.floor(62 / a) - 2, Math.floor(110 / b) - 2), dots = `<div class="${PRE}-dots" style="grid-template-columns:repeat(${b},${d}px);gap:2px">${`<i style="width:${d}px;height:${d}px"></i>`.repeat(p)}</div>`;
        const plain = numberLine(0, p, b, [[p, p, done ? 'on' : 'ask']], { jumps: list(a, (i) => [i * b, i * b + b]) });
        return card(plain, numberLine(0, p, b, [...list(a - 1, (i) => [i * b + b, i * b + b, '']), [p, p, 'ask']], { jumps: list(a, (i) => [i * b, i * b + b]) }), small || help || done ? dots : '');
      }
      const k = b > 10 ? b - b % 10 : a - a % 10, parts = b > 10 ? [[`${a} ${TIMES} ${k}`, a * k, k], [`${a} ${TIMES} ${b - k}`, a * (b - k), b - k]] : [[`${k} ${TIMES} ${b}`, k * b, k], [`${a - k} ${TIMES} ${b}`, (a - k) * b, a - k]];
      return card(numberLine(0, 500, 50, [[0, 0, ''], [250, 250, ''], [500, 500, ''], ...(done ? [[p, p, 'on']] : [])]), split(parts));
    }
    case 'divide': {
      if (R <= 10) return card(numberLine(0, A, B, [[0, 0, ''], [A, A, 'on']]), numberLine(0, A, B, [...list(R - 1, (i) => [(i + 1) * B, (i + 1) * B, '']), [A, A, 'on']], { jumps: list(R, (i) => [i * B, i * B + B]) }));
      return card(numberLine(0, A, A, [[0, 0, ''], [A, A, 'on']]), split([[`${B * easy(R)} \u00f7 ${B}`, easy(R), 10], [`${A - B * easy(R)} \u00f7 ${B}`, '?', R > 20 ? 7 : R - 10]]));
    }
    case 'hole': case 'holeleft': return card(numberLine(0, B, A, [[0, 0, ''], [B, B, 'on']]), numberLine(0, B, A, [...list(R - 1, (i) => [(i + 1) * A, (i + 1) * A, '']), [B, B, 'on']], { jumps: list(R, (i) => [i * A, i * A + A]) }));
    case 'only': { const top = (B + 6) * A; return (done ? '' : slots(3)) + main(ask(head, 'small'), !done && (pill || q.hint === 1) ? hint() : numberLine(0, top, A, [...list(help ? 6 : 3, (i) => [(i + 1) * A, (i + 1) * A, '']), ...q.got.map((v) => [+v, v, 'on'])].filter((m) => m[0] <= top))); }
    case 'round': {
      const lo = Math.floor(A / B) * B, hi = lo + B, far = A > 100 ? 1000 : 100, up = A % B * 2 === B ? [[A, hi, 'in the middle: up']] : [];
      // The first time a number lies exactly in the middle the rule stands there, because nobody can guess it.
      const rule = numberLine(lo, hi, B / 10, [[lo, lo, ''], [hi, hi, ''], [A, A, 'on']], { jumps: up });
      return card(done ? numberLine(lo, hi, B / 10, [[lo, lo, ''], [hi, hi, ''], [A, A, ''], [R, R, 'on']]) : q.rule ? rule : numberLine(0, far, far / 10, [...ends(far), [A, A, 'on']]), rule);
    }
    case 'most': {
      // The stones of this one are tall, and the card has to stay above them.
      if (/\//.test(s[0])) return main(ask(head, help && !pill ? 'small' : ''), pill || (done ? '' : q.hint === 1 ? note(hintOf(q)) : help ? compare(s) : '')) + (done ? compare([r]) : q.hint || pill ? '' : `<div class="${PRE}-short">${numberLine(0, 1, 0.5, [[0, 0, ''], [0.5, '\u00bd', ''], [1, 1, '']], { wide: 200 })}</div>`);
      const lo = Math.floor(+s[0]), rest = [[lo, lo, ''], [lo + 1, lo + 1, '']];
      return card(numberLine(lo, lo + 1, 0.1, [...rest, ...(done ? [[+r, r, 'on']] : [])]), `<div class="${PRE}-tens">${s.map((v) => v.padEnd(4, '0')).map((v) => (tied(s) ? `<span>${v.slice(0, 3)}<b>${v[3]}</b></span>` : `<span>${v.slice(0, 2)}<b>${v[2]}</b>${v[3]}</span>`)).join('')}</div>`);
    }
    case 'same': {
      if (s.length < 2) return pair(s[0], '=', 'The same meaning');
      const [a, d] = s[0].split('/').map(Number), [b, e] = s[1].split('/').map(Number);
      // Two lines of help want the room the bar has; two bars say it without any.
      const h = hintOf(q), long = h.includes(' by the ');
      if (help && !pill) return ask(head, size(head)) + main(bars([bar(d, a), bar(e, b)]));
      if (!done && q.hint && long && !pill) return ask(head, size(head)) + main(note(h).replace(' by the ', '<br>by the '));
      return beside(bars([bar(d, a)]), '');
    }
    case 'piece': { const [a, d] = s[0].split('/').map(Number), e = B; return beside(bars([bar(d, a), bar(e, done ? R : 0)]), bars([bar(d, a), bar(e, R)])); }
    case 'floor': return card(done ? '' : note(`${A} rows, ${B} in every row`), note(`Count by ${B}s`), squares(A, B, { sums: help }));

    case 'factors': { const f = q.want.find((v) => !q.got.includes(v) && q.field.includes(v)); return (done ? '' : slots(3)) + main(ask(head), hint(help && f ? `${f} ${TIMES} ${A / f} = ${A}` : hintOf(q))); }
    case 'oneprime': case 'primes': { const no = q.field.find((f) => !q.want.includes(f) && +f > 1); let d = 2; while (no && no % d) d++; return (done ? '' : slots(q.need)) + main(ask(head), hint(help && no ? `${no} is ${d} ${TIMES} ${no / d}: not prime` : hintOf(q))); }
    case 'fracplus': case 'fractake': { const [a, d] = s[0].split('/').map(Number), b = +s[1].split('/')[0], plus = what === 'fracplus'; return beside(bars([bar(d, done ? (plus ? a + b : a - b) : a)]), bars([bar(d, a, plus ? b : 0, { gone: plus ? 0 : b })])); }
    // The stones of this one are tall too: the line beside the question and not under it.
    case 'undec': { const n = Math.round(A * 10); return beside(!done && (q.hint || pill) ? '' : `<div class="${PRE}-short">${numberLine(0, 1, 0.1, [[0, 0, ''], [1, 1, ''], ...(done ? [[A, s[0], 'on']] : [])], { wide: 200 })}</div>`, bars([bar(10, n)])); }
    case 'dec': { const f = s[0].split('/').map(Number); return card(numberLine(0, 1, 0.1, [[0, 0, ''], [1, 1, ''], ...(done ? [[f[0] / f[1], r, 'on']] : [])]), f[1] === 10 ? bars([bar(10, f[0])], 300) : note('1 is all of it: 100 squares'), f[1] === 100 && (help || done) ? hundred([f[0]]) : ''); }

    case 'ops': {
      const f = s[0], [x, y, z] = s.slice(1).map(Number), op = (k) => ({ '+': '+', '-': MINUS, x: TIMES }[k]), [o1, o2] = f.replace(/[()abc]/g, ''), first = f.startsWith('(') || f === 'axb+c';
      const val = (a, o, b) => (o === '+' ? a + b : o === '-' ? a - b : a * b), step = first ? `${val(x, o1, y)} ${op(o2)} ${z}` : `${x} ${op(o1)} ${val(y, o2, z)}`;
      return card('', `<div class="${PRE}-title ${PRE}-next">${write(`${step} = ?`)}</div>`);
    }
    case 'decplus': case 'dectake': { const top = Math.ceil(Math.max(+s[0], +r)); return card(numberLine(0, Math.max(2, top), 1, [[0, 0, ''], [Math.max(2, top), Math.max(2, top), ''], [+s[0], s[0], done ? '' : 'on'], ...(done ? [[+r, r, 'on']] : [])].filter((m) => m[2] || Number.isInteger(m[0]))), column(s[0], s[1], what === 'decplus' ? '+' : MINUS)); }
    case 'part': { const [a, d] = s[0].split('/').map(Number), w = Math.max(210, d * 24); return beside(bars([bar(d, a, 0, { w, word: done ? B / d : '' })], w), bars([bar(d, a, 0, { w, word: B / d })], w)); }
    case 'up': case 'down': return card('', places(s[0], B, what === 'up'));
    case 'cubes': return card(done ? '' : note(`${A} wide, ${B} deep, ${C} high`), note(`One layer is ${A * B}. ${C} layers`), cubes(A, B, C, { layer: help }));

    case 'spell': case 'chunks': {
      // A word nobody has met yet is there to be looked at until the first stone has been
      // found; the rest is from memory, or it would be copying. After a miss the next one shows.
      const many = what === 'chunks' ? 25 : 30;
      return `<div class="${PRE}-pic">${pictureOf(q.word)}</div>` + main(title(q.title), chips(q.want.map((c, i) => (i < got ? [glyph(c, many), i === got - 1 ? 'new' : ''] : [glyph(c, many, `rgba(236,231,222,${q.first && !got ? 0.42 : i === got && q.hint ? 0.5 : 0})`), `empty${i === got ? ' here' : ''}`]))));
    }
    case 'two': return `<div class="${PRE}-pic">${pictureOf(q.word)}</div>` + main(title(q.title), chips(q.want.map((c, i) => (i < got ? [glyph(c, 27), i === got - 1 ? 'new' : ''] : [glyph(c, 27, `rgba(236,231,222,${i === got && q.hint ? 0.5 : 0})`), `empty${i === got ? ' here' : ''}`])), '', '<em>+</em>'));
    case 'parts': {
      // Every part has a meaning of its own; after a miss that is what the empty places say.
      const means = (p) => (p === 're' ? 'again' : (rootOf(p) || [0, { means: '' }])[1].means);
      return main(title(q.title, q.title.length > 31 ? 'small' : ''), chips(q.want.map((c, i) => (i < got ? [glyph(c, 27), i === got - 1 ? 'new' : ''] : [i === got && q.hint >= 2 ? glyph(c, 27, 'rgba(236,231,222,.5)') : q.hint && means(c) ? `<small>${means(c)}</small>` : '<s style="width:60px"></s>', `empty${i === got ? ' here' : ''}`])), '', '<em>+</em>'));
    }
    case 'opposite': return pair(s[0], '\u2194', 'The opposite');
    case 'strong': return s[0] === 'small' ? pair(s[0], '&gt;', 'Much smaller') : pair(s[0], '&lt;', /^Much bigger/.test(q.title) ? 'Much bigger' : 'Much stronger');
    case 'affix': return pair(q.title, '=', 'In one word');
    case 'short': return pair(s[0], '=', 'In one word');
    case 'plural': case 'past': case 'sound': case 'belongs': {
      const t = done ? factOf(q).replace(new RegExp(`(^|\\W)${r}(?=\\W*$|\\W)(?![\\s\\S]*\\W${r}\\W)`), `$1<mark>${r}</mark>`) : q.title;
      const grammar = what === 'plural' || what === 'past', second = () => (!grammar ? note(`Here it means: ${GLOSS.get(r)}`) : r === s[0] ? note('Nothing is added') : chips([[blanks(s[0], r, q.more).join('').replace(/[^_]+|_/g, (c) => (c === '_' ? '<b></b>' : glyph(c, 27, BONE))), 'empty here count']]));
      return main(ask(t, t.replace(/<.?mark>/g, '').length > 31 ? 'small' : ''), pill || (done || !q.hint ? '' : help ? second() : note(hintOf(q))));
    }
    // How many letters are missing is the first help: a short line for every one of them.
    case 'tricky': case 'hard': return main(title(q.title), `<div class="${PRE}-word">${q.before ? glyph(q.before, 32, BONE) : ''}${chips([done ? [glyph(r, 30), 'new'] : help ? [glyph(r[0], 30, 'rgba(236,231,222,.5)') + `<s style="width:${r.length * 9 - 8}px"></s>`, 'empty here'] : [q.hint ? list(r.length, () => '<b></b>').join('') : `<s style="width:${Math.max(18, r.length * 13)}px"></s>`, `empty here${q.hint ? ' count' : ''}`]])}${q.after ? glyph(q.after, 32, BONE) : ''}</div>`);
    case 'root': { const e = ROOTS.get(s[0]), w = e.words[q.hint >= 2 ? 1 : 0], i = w.indexOf(s[0]); return main(title(done ? head : q.title.replace(/\u201c[^\u201d]*\u201d in \u201c[^\u201d]*\u201d means \?/, `What does \u201c${s[0]}\u201d mean?`)), `<div class="${PRE}-root">${i < 0 ? w : `${w.slice(0, i)}<b>${s[0]}</b>${w.slice(i + s[0].length)}`}</div>`, !done && q.hint ? `<div class="${PRE}-hint">${hintOf(q)}</div>` : ''); }

    case 'tally': {
      if (look) return main(title('Add them up'), chips(s.map((v, i) => (i === show ? [glyph(v, 38), 'new'] : ['', 'empty'])), `${PRE}-shape`));
      return card(chips(s.map((v) => [done ? glyph(v, 30) : '', done ? '' : 'empty']), '', '<em>+</em>'), `<div class="${PRE}-title ${PRE}-next">${write(`${s.join(' + ')} = ?`)}</div>`);
    }
    default: {
      // What has to be remembered stands there in the order it was shown. Backwards it is filled from the other end.
      const n = q.look.length, shown = look || peek, from = (i) => (q.back ? n - 1 - i : i);
      return main(title(look ? (q.back ? 'Look! Then backwards' : 'Look!') : q.title), chips(q.look.map((c, i) => (from(i) < got ? [glyph(c, 36, INK, false)] : shown ? [glyph(c, 36, INK, false), from(i) === got && !look ? 'here' : ''] : ['', `empty${from(i) === got ? ' here' : ''}`])), `${PRE}-shape`), q.back ? `<svg class="${PRE}-back" viewBox="0 0 200 12"><path d="M196 6H6M14 1 5 6l9 5" fill="none" stroke="${AMBER}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>` : '');
    }
  }

  /** A word, a sign, and the place for the other one. */
  function pair(a, sign, small = '') {
    const t = !done && q.hint === 1 ? hintOf(q) : small || q.title;
    return main(title(t, t.length > 31 ? 'small' : ''), `<div class="${PRE}-pair"><span class="${PRE}-big">${a}</span><em>${sign}</em>${word()}</div>`);
  }
}
