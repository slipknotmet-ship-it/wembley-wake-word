import { SPELL, CHUNKS, TWO, OPPOSITE, PLURAL, PAST, SOUND, AFFIX, SAME, SHORT, TRICKY, HARD, STRONG, ROOTS, PARTS, BELONGS, GLOSS, HAVE, alike } from './words.js';
import { SHAPE_NAMES } from './glyphs.js';

/**
 * learn/steps.js - what there is to learn, grade by grade, and how it is asked.
 *
 * The steps of US grades 2 to 5 in the order of the school year (Common Core: the
 * standard stands beside each). A step is a list of questions, the easier ones first;
 * a question is a line of text, "add:38:27" or "past:go"; and for every kind of
 * question there is one function here that says what stands on the card, what the
 * right answer is, and what lies about beside it.
 *
 * What lies beside it are the answers a child gets by the usual mistake: 55 for
 * 38 + 27 (forgot to carry), 35 for 52 - 27 (took the small from the big), 3.12 for
 * 1.5 + 2.7. Never a second right one, and nothing that is as much as the right one:
 * beside() sees to that, whatever the list of traps says. tools/learn-node.mjs works
 * every answer out again without looking in here.
 */
const range = (a, b, f = (i) => i) => { const o = []; for (let i = a; i <= b; i++) o.push(f(i)); return o; };
const cross = (a, b, f) => a.flatMap((x) => b.map((y) => f(x, y))).filter(Boolean);
const flip = (n) => (n > 9 ? +String(n).split('').reverse().join('') : n);
const digits = (n) => String(n).split('').map(Number);
const MINUS = '\u2212', TIMES = '\u00d7', OVER = '\u00f7';

/** How much a sign says, whatever way it is written: 1/2 and 2/4 are as much. NaN for words. */
export const valueOf = (s) => {
  let m;
  if ((m = /^(\d+)\/(\d+)$/.exec(s))) return m[1] / m[2];
  if ((m = /^(\d+):(\d\d)$/.exec(s))) return m[1] * 60 + +m[2];
  return /^\d+(\.\d+)?$/.test(s) ? +s : NaN;
};
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const even = (a, b) => a === b || Math.abs(valueOf(a) - valueOf(b)) < 1e-9;
/** Decimals are counted in hundredths and thousandths, as whole numbers: 0.1 + 0.2 is not to be 0.30000000000000004. */
const exact = (s, k = 1000) => { const [w, f = ''] = String(s).split('.'); return +w * k + Math.round(+`0.${f || 0}` * k); };
const plainly = (n, k = 1000) => { const w = Math.floor(n / k), f = String(k + (n % k)).slice(1).replace(/0+$/, ''); return f ? `${w}.${f}` : String(w); };

/* --------------------------------------------------------- the questions
 * The lists are the same on every phone and after every update, because what a child
 * has missed is kept by its line of text. So these dice always fall the same way. */
const dice = (s) => () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const throws = (seed) => { const r = dice(seed); return { n: (a, b) => a + Math.floor(r() * (b - a + 1)), of: (l) => l[Math.floor(r() * l.length)] }; };
/** `n` different ones out of whatever `f` comes up with; what it gives back nothing for does not count. */
function some(n, seed, f) { const o = new Set(), t = throws(seed); for (let i = 0; i < 20000 && o.size < n; i++) { const v = f(t); if (v) o.add(v); } return [...o]; }
/** One of each in turn, as long as they last. */
const turns = (...lists) => { const o = []; for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) for (const l of lists) if (i < l.length) o.push(l[i]); return o; };
const sorted = (l, f) => { const k = new Map(l.map((id) => [id, f(...id.split(':').slice(1).map((x) => (Number.isNaN(+x) ? x : +x)))])); return [...l].sort((a, b) => k.get(a) - k.get(b)); };
const ones = (n) => n % 10, tens = (n) => Math.floor(n / 10) % 10;

const FACTS = turns(sorted(cross(range(2, 10), range(2, 10), (a, b) => a + b >= 8 && `add:${a}:${b}`), (a, b) => a + b - (a === b ? 3 : 0)), sorted(cross(range(2, 10), range(2, 10), (b, r) => b + r >= 8 && `take:${b + r}:${b}`), (a, b) => a + b));
const HUNDRED = [...sorted(range(1, 19, (k) => `make:100:${k * 5}`), (_, a) => (a % 10 ? 200 : 0) - a), ...some(41, 11, (t) => { const a = t.n(2, 13) * 5, b = t.n(1, 9) * 5; return a + b <= 90 && a >= b && (a % 10 || b % 10) && `make:100:${a}:${b}`; })];
const PLACES = turns(
  [...some(14, 21, (t) => `built:${t.n(1, 9)}:${t.n(1, 9)}:${t.n(1, 9)}`), ...some(8, 22, (t) => `built:${t.n(1, 9)}:0:${t.n(1, 9)}`), ...some(4, 23, (t) => `built:${t.n(1, 9)}:${t.n(1, 9)}:0`), ...some(8, 24, (t) => `built:${t.n(1, 9)}:${t.n(1, 9)}:${t.n(1, 9)}:back`)],
  [...some(12, 25, (t) => `shift:${t.n(110, 880)}:${t.of([100, -100, 10])}`), ...some(20, 26, (t) => { const k = t.of([10, -10, 1, -1]), n = t.n(12, 88) * 10 + (k === 1 ? 9 : k === -1 ? 0 : t.n(0, 9)); return (Math.abs(k) !== 10 || tens(n) === (k > 0 ? 9 : 0)) && n + k > 99 && n + k < 1000 && `shift:${n}:${k}`; })],
);
const COUNTS = turns(some(13, 31, (t) => `by:10:${t.n(4, 28) * 10 + t.of([0, 0, 3, 7])}`), some(13, 32, (t) => `by:5:${t.n(7, 60) * 5}`), some(13, 33, (t) => `by:2:${t.n(24, 130) * 2}`), some(13, 34, (t) => `by:100:${t.n(0, 6) * 100 + t.of([0, 20, 50, 40, 75])}`), some(13, 35, (t) => `by:25:${t.n(0, 36) * 25}`)).filter((id) => !/:0$/.test(id) || /:\d+0$/.test(id));
const two = (t) => t.n(1, 8) * 10 + t.n(1, 9);
const PLUS100 = [...some(24, 41, (t) => { const a = two(t), b = two(t); return ones(a) + ones(b) < 10 && a + b < 100 && `add:${a}:${b}`; }), ...some(44, 42, (t) => { const a = two(t), b = two(t); return ones(a) + ones(b) >= 10 && a + b <= 100 && `add:${a}:${b}`; })];
const MINUS100 = [...some(20, 43, (t) => { const a = two(t) + 10, b = two(t); return ones(a) > ones(b) && a - b > 9 && `take:${a}:${b}`; }), ...some(48, 44, (t) => { const a = two(t) + 10, b = two(t); return ones(a) < ones(b) && a - b > 5 && `take:${a}:${b}`; })];
const GAPS = turns(some(24, 51, (t) => { const a = two(t), c = two(t) + 10; return c - a > 10 && c < 100 && ones(c) !== ones(a) && `gapplus:${a}:${c}`; }), some(20, 52, (t) => { const b = t.n(1, 4) * 10 + t.of([0, 0, 5, t.n(1, 9)]), c = t.n(15, 60); return b + c < 100 && `gaptake:${b}:${c}`; }), some(20, 53, (t) => { const a = two(t), c = two(t) + 10; return c - a > 10 && c < 100 && `gapfrom:${c}:${a}`; }));
/** Four to put in a row. First with different hundreds, then with the same figures over and over. */
const ROWS = [...some(18, 61, (t) => { const l = [t.n(100, 320), t.n(330, 540), t.n(550, 760), t.n(770, 989)]; return `order:${l.sort((a, b) => ones(a) - ones(b)).join(':')}`; }),
  ...some(44, 62, (t) => { const [a, b, c] = [t.n(1, 9), t.n(0, 9), t.n(1, 9)], l = new Set([a * 100 + b * 10 + c, a * 100 + c * 10 + b, c * 100 + b * 10 + a, c * 100 + a * 10 + b]); return new Set([a, b, c]).size === 3 && l.size === 4 && `order:${[...l].join(':')}`; })];
const CLOCKS = [...some(12, 71, (t) => `clock:${t.n(1, 12)}:30`), ...some(16, 72, (t) => `clock:${t.n(1, 12)}:${t.of([15, 45])}`), ...some(44, 73, (t) => `clock:${t.n(1, 12)}:${t.of([5, 10, 20, 25, 35, 40, 50, 55])}`)];
const COINS = sorted(some(64, 81, (t) => { const c = [t.n(0, 3), t.n(0, 4), t.n(0, 3), t.n(0, 4)], n = c.reduce((a, b) => a + b), v = c[0] * 25 + c[1] * 10 + c[2] * 5 + c[3]; return n >= 3 && n <= 7 && v >= 12 && v < 100 && c.filter(Boolean).length > 1 && `coins:${c.join(':')}`; }), (q, d, n, p) => q * 3 + d + n + p + [q, d, n, p].filter(Boolean).length * 2);

const table = (what, lo, hi) => sorted(cross(range(2, hi), range(2, hi), (a, b) => (a > lo || b > lo) && `${what}:${a}:${b}`), (a, b) => a * b);
const TIMES5 = turns(table('groups', 0, 5), table('times', 0, 5), cross(range(3, 5), range(2, 5), (a, b) => `again:${a}:${b}`));
const DIVIDE = sorted(cross(range(2, 10), range(2, 10), (a, b) => a * b > 5 && `divide:${a * b}:${a}`), (a) => a);
const HOLES = turns(sorted(cross(range(2, 10), range(3, 10), (a, b) => (a > 5 || b > 5) && `hole:${a}:${a * b}`), (a, p) => p), sorted(cross(range(2, 10), range(3, 10), (a, b) => (a > 5 || b > 5) && `holeleft:${a}:${a * b}`), (a, p) => p));
const ONLY = [3, 4, 6, 9, 7, 8].flatMap((k) => range(1, Math.floor(100 / k) - 5).filter((lo) => lo <= 10).map((lo) => `only:${k}:${lo}`)).sort((a, b) => { const [, k, l] = a.split(':').map(Number), [, m, n] = b.split(':').map(Number); return l * 2 + k - n * 2 - m; });
/** The ones that end exactly in the middle come last: see `rule`. */
const ROUND = [...turns(some(24, 91, (t) => { const n = t.n(21, 398); return n % 10 && n % 10 !== 5 && `round:${n}:10`; }), some(24, 92, (t) => { const n = t.n(110, 980); return n % 100 && n % 10 && n % 100 !== 50 && `round:${n}:100`; })), ...turns(some(9, 93, (t) => `round:${t.n(2, 39) * 10 + 5}:10`), some(8, 94, (t) => `round:${t.n(1, 9) * 100 + 50}:100`))];
const three = (t) => t.n(1, 8) * 100 + t.n(0, 9) * 10 + t.n(1, 9);
const SUMS3 = turns(sorted(some(36, 101, (t) => { const a = three(t), b = three(t); return a + b < 1000 && ones(a + b) && `add:${a}:${b}`; }), (a, b) => (ones(a) + ones(b) > 9) + (tens(a) + tens(b) > 8)), sorted(some(36, 102, (t) => { const a = three(t) + 100, b = three(t); return a - b > 40 && a < 1000 && ones(a) !== ones(b) && `take:${a}:${b}`; }), (a, b) => (ones(a) < ones(b)) + (tens(a) < tens(b))));
const MOST = turns(some(32, 111, (t) => { const d = t.of([4, 5, 6, 8, 10, 12]), l = new Set([t.n(1, d - 1), t.n(1, d - 1), t.n(1, d - 1)]); return l.size === 3 && `most:${[...l].map((n) => `${n}/${d}`).join(':')}`; }), some(32, 112, (t) => { const n = t.of([1, 1, 2, 2, 3, 5]), l = new Set(range(1, 3, () => t.of([2, 3, 4, 5, 6, 8, 10, 12]))); return l.size === 3 && Math.min(...l) > n && `most:${[...l].map((d) => `${n}/${d}`).join(':')}`; }));
const KIN = [['1/2', '2/4', '3/6', '4/8', '5/10', '6/12'], ['1/3', '2/6', '3/9', '4/12'], ['1/4', '2/8', '3/12']];
const ALIKES = turns(KIN.flatMap(([a, ...l]) => l.map((b) => `same:${a}:${b}`)), KIN.flatMap(([a, ...l]) => l.map((b) => `piece:${a}:${b.split('/')[1]}`)), KIN.flatMap(([a, ...l]) => l.map((b) => `same:${b}:${a}`)), KIN.flatMap(([, ...l]) => l.flatMap((a) => l.map((b) => a !== b && `same:${a}:${b}`))).filter(Boolean));
const FLOORS = sorted(cross(range(3, 9), range(3, 10), (a, b) => a <= b + 2 && `floor:${a}:${b}`), (a, b) => a * b);

const TIMES2 = sorted(some(66, 121, (t) => { const a = t.n(12, 48), b = t.n(3, 9); return ones(a) && a * b < 400 && `times:${a}:${b}`; }), (a, b) => a * b + ones(a) * b);
const DIVIDE2 = sorted(some(60, 122, (t) => { const q = t.n(12, 29), d = t.n(3, 7); return q % 10 && q * d <= 150 && `divide:${q * d}:${d}`; }), (p, d) => p + d * 5);
const inside = (n) => range(2, Math.floor(n / 2)).filter((d) => n % d === 0);
const FACTORS = range(12, 108).filter((n) => inside(n).length >= 3).map((n) => `factors:${n}`);
const isPrime = (n) => n > 1 && range(2, Math.floor(Math.sqrt(n))).every((d) => n % d);
const PRIMES = turns(range(2, 97).filter(isPrime).map((p) => `oneprime:${p}`), [1, 3, 5, 9, 12, 15, 18, 21, 25, 28, 33, 36, 40, 42, 46, 50, 54, 58, 62, 66].map((lo) => `primes:${lo}`));
const LOWEST = [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 5], [2, 5], [3, 5], [4, 5], [1, 6], [5, 6], [3, 8], [5, 8], [7, 8], [3, 10], [7, 10]];
const PIECES = LOWEST.flatMap(([n, d]) => range(2, 6).filter((k) => d * k <= 24 && !(n === 1 && d < 5 && d * k <= 12)).map((k) => `piece:${n}/${d}:${d * k}`)).sort((a, b) => +a.split(':')[2] - +b.split(':')[2]);
const TOPS = turns(some(34, 131, (t) => { const d = t.of([4, 5, 6, 8, 9, 10, 12]), a = t.n(1, d - 2), b = t.n(1, d - 1 - a); return `fracplus:${a}/${d}:${b}/${d}`; }), some(30, 132, (t) => { const d = t.of([5, 6, 8, 9, 10, 12]), a = t.n(3, d - 1), b = t.n(1, a - 1); return `fractake:${a}/${d}:${b}/${d}`; }));
const TENTHS = [...turns(range(1, 9, (n) => `dec:${n}/10`), range(1, 9, (n) => `undec:0.${n}`)), ...turns(some(20, 141, (t) => { const n = t.n(11, 98); return ones(n) && `dec:${n}/100`; }), range(1, 9, (n) => `dec:0${n}/100`.replace(':0', ':')))];
/**
 * Three to compare, in three kinds, or there would be a way that needs no looking: one place
 * against two that only look more (0.4, 0.33, 0.04); two places that win by their tenths
 * (0.52, 0.4, 0.38); and as many tenths, so that it is the hundredths (0.63, 0.6, 0.61).
 */
const LARGER = turns(...[0, 1, 2].map((kind) => some(20, 151 + kind, (t) => {
  const w = t.of([0, 0, 0, 1, 2]), a = t.n(3, 9), b = a - 1, c = t.n(1, 8), l = [
    () => [`${w}.${a}`, `${w}.${b}${t.n(1, 9)}`, t.of([`${w}.0${t.n(1, 9)}`, `${w}.${t.n(1, b)}${t.n(1, 9)}`])],
    () => [`${w}.${a}${t.n(1, 9)}`, `${w}.${b}`, t.of([`${w}.0${t.n(1, 9)}`, `${w}.${t.n(1, b)}${t.n(1, 9)}`])],
    () => [`${w}.${a}${t.n(c + 1, 9)}`, `${w}.${a}`, `${w}.${a}${c}`],
  ][kind]();
  const k = t.n(0, 2); return new Set(l).size === 3 && `most:${[...l.slice(k), ...l.slice(0, k)].join(':')}`;
})));

const TIMES3 = sorted(some(60, 161, (t) => { const a = t.n(11, 25), b = t.n(11, 25); return ones(a) && ones(b) && a * b < 500 && `times:${a}:${b}`; }), (a, b) => a * b);
const FIRST = turns(...['a+bxc', '(a+b)xc', 'axb+c', 'ax(b+c)', 'a-bxc', '(a-b)xc'].map((f, i) => some(11, 170 + i, (t) => { const [a, b, c] = [f[0] === 'a' && f[1] === '-' ? t.n(20, 50) : t.n(2, 9) + (f.includes('a-b') ? 6 : 0), t.n(2, 8), t.n(2, 9)]; return b !== c && (f !== 'a-bxc' || a - b * c > 1) && `ops:${f}:${a}:${b}:${c}`; })));
const dot = (n) => `${Math.floor(n / 10)}.${n % 10}`;
const DECIMALS = turns(some(24, 181, (t) => { const a = t.n(11, 79), b = t.n(11, 79); return ones(a) && ones(b) && ones(a) + ones(b) !== 10 && a + b < 100 && `decplus:${dot(a)}:${dot(b)}`; }), some(24, 182, (t) => { const a = t.n(31, 98), b = t.n(11, 79); return a - b > 4 && ones(a) && ones(b) && ones(a) !== ones(b) && `dectake:${dot(a)}:${dot(b)}`; }), some(14, 183, (t) => { const a = t.n(11, 69), b = t.of([25, 75, 15, 35, 45]); return ones(a) && `decplus:${dot(a)}:0.${b}`; }));
const PARTSOF = sorted([[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [2, 5], [3, 5], [4, 5], [5, 6], [3, 8], [5, 8], [3, 10], [7, 10]].flatMap(([n, d]) => range(2, 9).filter((k) => d * k >= 10 && d * k <= 60 && n * k > 2 && (n > 1 || k > 5)).map((k) => `part:${n}/${d}:${d * k}`)), (f, n) => n + 8 * +f.split('/')[0]);
const MOVES = [...['3.4', '0.7', '2.5', '1.8', '0.6', '4.2', '0.35', '1.25', '6.1', '0.9', '0.08', '7.3', '5.6'].flatMap((x) => [`up:${x}:10`, `up:${x}:100`]), ...[45, 7, 32, 60, 85, 120, 9, 254, 18, 73].flatMap((x) => [`down:${x}:10`, `down:${x}:100`]), ...['3.2', '4.5', '12.5', '20.4', '6.8'].map((x) => `down:${x}:10`)];
const BOXES = sorted(some(58, 191, (t) => { const [a, b, c] = [t.n(2, 5), t.n(2, 6), t.n(2, 5)]; return a * b * c <= 120 && a * b * c > 11 && `cubes:${a}:${b}:${c}`; }), (a, b, c) => a * b * c);
const ADDUP = [...some(22, 201, (t) => `tally:${t.n(2, 6)}:${t.n(2, 6)}:${t.n(2, 9)}`), ...some(24, 202, (t) => `tally:${t.n(2, 9)}:${t.n(2, 9)}:${t.n(2, 9)}:${t.n(2, 9)}`)];

const list = (what, m) => [...m.keys()].map((w) => `${what}:${w}`);

/**
 * `n` is how many of them make a round, `think` the seconds somebody who stands still
 * has before he is there: what can be known by heart 9 to 11, what has to be worked
 * out 12 to 17, and the older the child, the nearer to the low end. For a question of
 * several stones it is the time for each of them.
 */
const S = (grade, id, name, n, think, pool) => ({ grade, id, name, n, think, pool });
export const STEPS = {
  numbers: [
    S(2, 'facts', 'Facts to 20', 5, 11, FACTS),                                        // 2.OA.2
    S(2, 'make100', 'Make 100', 2, 15, HUNDRED),                                       // 2.NBT.5
    S(2, 'places', 'Hundreds, tens and ones', 4, 14, PLACES),                          // 2.NBT.1, 8
    S(2, 'count', 'Count by 2, 5, 10, 25, 100', 2, 12, COUNTS),                        // 2.NBT.2
    S(2, 'plus100', 'Plus with two digits', 4, 17, PLUS100),                           // 2.NBT.5
    S(2, 'minus100', 'Minus with two digits', 4, 17, MINUS100),                        // 2.NBT.5
    S(2, 'gap', 'The missing number', 4, 17, GAPS),                                    // 2.OA.1
    S(2, 'order', 'Small to big', 2, 12, ROWS),                                        // 2.NBT.4
    S(2, 'clock', 'The clock', 4, 15, CLOCKS),                                         // 2.MD.7
    S(2, 'coins', 'Coins', 4, 17, COINS),                                              // 2.MD.8
    S(3, 'times5', `Times to 5 ${TIMES} 5`, 5, 10.5, TIMES5),                          // 3.OA.1, 7
    S(3, 'times10', `Times to 10 ${TIMES} 10`, 5, 10, table('times', 5, 10)),          // 3.OA.7
    S(3, 'divide', 'Divide', 5, 10, DIVIDE),                                           // 3.OA.2, 7
    S(3, 'hole', 'The missing factor', 5, 10, HOLES),                                  // 3.OA.4
    S(3, 'only', 'Find the 3s to the 9s', 2, 11, ONLY),                                // 3.OA.9
    S(3, 'round', 'Round to 10 and 100', 4, 14, ROUND),                                // 3.NBT.1
    S(3, 'sums3', 'Plus and minus to 1000', 3, 16.5, SUMS3),                           // 3.NBT.2
    S(3, 'most', 'Which fraction is the greatest', 4, 14, MOST),                       // 3.NF.3d
    S(3, 'alike', 'Fractions that are the same', 4, 14, ALIKES),                       // 3.NF.3b
    S(3, 'floor', 'How big is a floor', 4, 14, FLOORS),                                // 3.MD.7
    S(4, 'times2', `14 ${TIMES} 6`, 4, 15.5, TIMES2),                                  // 4.NBT.5
    S(4, 'divide2', `84 ${OVER} 6`, 4, 15.5, DIVIDE2),                                 // 4.NBT.6
    S(4, 'factors', 'Find the factors', 2, 12, FACTORS),                               // 4.OA.4
    S(4, 'primes', 'Prime or not', 3, 12, PRIMES),                                     // 4.OA.4
    S(4, 'pieces', '2/3 = ?/12', 4, 14, PIECES),                                       // 4.NF.1
    S(4, 'tops', '3/8 + 2/8', 4, 14, TOPS),                                            // 4.NF.3
    S(4, 'tenths', 'Tenths: 7/10 = 0.7', 4, 11, TENTHS),                               // 4.NF.6
    S(4, 'larger', 'Which decimal is the greatest', 4, 12, LARGER),                    // 4.NF.7
    S(5, 'times3', `12 ${TIMES} 15`, 3, 16, TIMES3),                                   // 5.NBT.5
    S(5, 'first', 'First times, then plus', 4, 14, FIRST),                             // 5.OA.1
    S(5, 'decimals', '1.5 + 2.7', 4, 14, DECIMALS),                                    // 5.NBT.7
    S(5, 'part', '3/4 of 20', 4, 14, PARTSOF),                                         // 5.NF.4
    S(5, 'moves', `${TIMES} and ${OVER} by 10 and 100`, 4, 11, MOVES),                 // 5.NBT.2
    S(5, 'cubes', 'Cubes in a box', 4, 14, BOXES),                                     // 5.MD.5
  ],
  words: [
    S(2, 'spell', 'Spelling: oa, ai, silent e', 2, 11, list('spell', SPELL)),      // 2.RF.3, 2.L.2d
    S(2, 'two', 'Two words in one', 2, 11, list('two', TWO)),                          // 2.L.4d
    S(2, 'opposite', 'The opposite', 4, 10.5, list('opposite', OPPOSITE)),             // 2.L.5
    S(2, 'plural', 'More than one', 4, 10, list('plural', PLURAL)),                    // 2.L.1b
    S(3, 'past', 'Yesterday: go, went', 4, 10, list('past', PAST)),                    // 3.L.1d
    S(3, 'sound', 'The same sound', 4, 10.5, list('sound', SOUND)),                    // 3.L.2, 4
    S(3, 'affix', 'un-, re-, -ful, -less', 4, 11, list('affix', AFFIX)),               // 3.L.4b
    S(3, 'same', 'The same meaning', 4, 10, list('same', SAME)),                       // 3.L.5
    S(3, 'short', "Short for: don't", 4, 10, list('short', SHORT)),                    // 2.L.2c
    S(4, 'chunks', 'Long words out of parts', 2, 14, list('chunks', CHUNKS)),          // 4.RF.3
    S(4, 'tricky', 'Tricky spots', 4, 12, list('tricky', TRICKY)),                     // 4.L.2d
    S(4, 'strong', 'Stronger words', 4, 10.5, list('strong', STRONG)),                 // 4.L.5c
    S(5, 'roots', 'What the parts mean', 4, 11, turns(list('root', ROOTS), list('parts', PARTS))), // 5.L.4b
    S(5, 'belongs', "its and it's", 4, 9.5, list('belongs', BELONGS)),                 // 5.L.2
    S(5, 'hard', 'Hardest spelling', 4, 11, list('hard', HARD)),                       // 5.L.2e
  ],
  remember: [
    S(2, 'mem4', 'Four things', 2, 11, ['mem:4']),
    S(2, 'mem5', 'Five things', 2, 11, ['mem:5']),
    S(3, 'mem6', 'Six things', 2, 11, ['mem:6']),
    S(4, 'back3', 'Three, backwards', 2, 12, ['back:3']),
    S(4, 'back4', 'Four, backwards', 2, 12, ['back:4']),
    S(5, 'back5', 'Five, backwards', 2, 12, ['back:5']),
    S(5, 'tally', 'Numbers added on the way', 4, 10, ADDUP),
  ],
};
export const GRADES = [2, 3, 4, 5];
/** The first step of a grade. */
export const startOf = (kind, grade) => STEPS[kind].findIndex((s) => s.grade === grade);

/* ------------------------------------------------- what lies about beside it */
const fit = (v) => (typeof v === 'number' ? Number.isInteger(v) && v > 0 && v < 10000 : !!v);
/**
 * What lies beside the right ones: the worst trap first, so that it stays when there is
 * only room for a few; then the others; and if that is not enough, something near.
 * Nothing that is as much as a right one, and no two that are as much as each other.
 */
function beside(q, n, traps, near, D, ok = () => true) {
  const o = [], add = (v, loose) => { if (o.length >= n || !fit(v)) return; const s = String(v); if (ok(s) && ![...q.want, ...o].some((w) => even(w, s) || (loose && flip(+w) === +s))) o.push(s); };
  const [worst, ...rest] = traps.filter((v) => fit(v));
  add(worst, false); for (const v of D.mix(rest)) add(v, false);
  if (near) for (const v of near) add(v, true);
  return o;
}
/** Numbers near this one, nearer ones first, but never twice in the same order. */
const around = (r, D, by = [1, -1, 10, -10, 2, -2, 11, -11, 5, -5, 9, -9, 3, -3, 4, 6, 7, 8, 12, 13]) => [...D.mix(by.slice(0, 6)), ...D.mix(by.slice(6))].map((d) => r + d);
const one = (q, r, n, traps, D, near = around(+r, D)) => {
  q.want = [String(r)];
  // How many of them are less than the right one is thrown every time, or it would nearly always be the one in the middle.
  const [worst, ...rest] = traps.filter((v) => fit(v)), all = [...new Set([...D.mix(rest), ...near])].filter((v) => fit(v) && v !== worst && v !== +r);
  const k = Math.max(0, Math.floor(D.rnd() * (n + 1)) - (worst < r)), lo = all.filter((v) => v < r).slice(0, k);
  q.more = beside(q, n, [worst], [...lo, ...all.filter((v) => v > r).slice(0, n - 1 - lo.length), ...all], D);
};
/** 52 - 27 by somebody who takes the small figure from the big one in every column. */
const column = (a, b, f) => +digits(a).map((x, i, l) => { const k = l.length - 1 - i, y = Math.floor(b / 10 ** k) % 10; return f(x, y); }).join('');
const frac = (s) => s.split('/').map(Number);
const signs = (f) => f.replace('x', ` ${TIMES} `).replace('+', ' + ').replace('-', ` ${MINUS} `);

const sum = (q, a, b, D) => {
  const r = a + b, c1 = ones(a) + ones(b) > 9, c2 = tens(a) + tens(b) + c1 > 9;
  if (r <= 20) one(q, r, 4, [r - 1, r + 1, Math.abs(a - b), r + 2, r - 2, r + 10], D);
  else if (r <= 100) one(q, r, 4, [...(c1 ? [r - 10, r + 10] : [r + 10, r - 10]), r + 1, r - 1, r - 11, r + 11, r - 20, r + 20], D);
  else one(q, r, 3, [c1 || c2 ? column(Math.max(a, b), Math.min(a, b), (x, y) => (x + y) % 10) : r + 100, c1 ? r - 10 : r + 10, c2 ? r - 100 : r + 100, r + 1, r - 1], D);
};
const less = (q, a, b, D) => {
  const r = a - b, borrow = ones(a) < ones(b) || (a > 99 && tens(a) < tens(b)), lazy = column(a, b, (x, y) => Math.abs(x - y));
  if (a <= 20) one(q, r, 4, [r + 1, r - 1, r + 2, a < 11 ? a : r + 10, r - 2], D);
  else if (a <= 100) one(q, r, 4, borrow ? [lazy, r + 10, r - 1, r + 1, r - 10] : [a + b < 100 ? a + b : r + 10, r - 10, r + 10, r + 1, r - 1], D);
  else one(q, r, 3, borrow ? [lazy, r + 10, r + 100, r - 10, r - 100] : [r + 100, r - 10, r + 10, r + 1], D);
};
const product = (q, a, b, D) => {
  const r = a * b, [ta, oa, tb, ob] = [a - ones(a), ones(a), b - ones(b), ones(b)];
  if (a <= 10 && b <= 10) one(q, r, 4, [a * (b + 1), a * (b - 1), (a + 1) * b, (a - 1) * b, a + b, r + 2, r - 2].filter((v) => v > 1), D, around(r, D).filter((v) => v > 1));
  else if (b <= 10) one(q, r, 3, [oa * b > 9 ? ta * b + (oa * b) % 10 : ta * b, ta + oa * b, r + 10, r - 10, (a + 1) * b, (a - 1) * b], D);
  else one(q, r, 3, [ta * tb + oa * ob, a * ob + a * (tb / 10), r + 10, r - 10, a * (b - 1), r + 100], D);
};
/** Something of `n`, and what the signs beside it must not say as well. */
const quotes = (w) => `\u201c${w}\u201d`;
const MUST = [1, 9, 15, 21, 25, 27, 33, 35, 39, 45, 49, 51, 55, 57, 63, 65, 69, 75, 77, 81, 85, 87, 91, 93, 95, 99];
const word = (q, title, e, D) => { q.title = title; q.want = [e.right]; q.more = [...e.beside]; if (q.more.length > 2) q.more = [q.more[0], ...D.mix(q.more.slice(1))]; };
const gap = (q, e, D) => { q.title = e.clue; q.before = e.before; q.after = e.after; q.part = e.part; q.want = [e.part]; q.more = [e.beside[0], ...D.mix(e.beside.slice(1))]; };

const ASK = {
  add(q, D, a, b) { q.title = `${a} + ${b} = ?`; sum(q, a, b, D); },
  take(q, D, a, b) { q.title = `${a} ${MINUS} ${b} = ?`; less(q, a, b, D); },
  make(q, D, goal, a, b = 0) { q.title = `Make ${goal}`; q.way = 'sum'; q.goal = goal; q.start = b ? [a, b] : [a]; q.total = a + b; q.want = []; q.more = pile(goal - q.total, D); },
  built(q, D, h, t, o, back) {
    const part = (n, w) => n && `${n} ${w}${n === 1 ? '' : 's'}`, say = [part(h, 'hundred'), part(t, 'ten'), part(o, 'one')];
    q.title = (back ? [say[2], say[0], say[1]] : say).filter(Boolean).join(' ');
    const n = (...d) => +d.join(''), r = n(h, t, o);
    one(q, r, 4, back ? [n(o, h, t), n(h, o, t), n(t, h, o), n(o, t, h)] : t && o ? [n(h, o, t), n(t, h, o), n(o, t, h), r + 100] : [n(h, t + o), t ? n(t, h, o) : n(h, o, 0), n(h, 0, t + o, 0), t ? n(h, 0, t) : n(o, 0, h)], D, [r + 1, r + 10, r - 100, r + 100].filter((v) => v > 99));
  },
  shift(q, D, n, k) { q.title = `${Math.abs(k)} ${k > 0 ? 'more' : 'less'} than ${n}`; const r = n + k, u = Math.abs(k); one(q, r, 4, [n + (u === 100 ? 10 : 100) * Math.sign(k), n - k, n + (u === 1 ? 10 : 1) * Math.sign(k), u < 100 && Math.floor(r / u) % 10 === (k > 0 ? 0 : 9) ? n + k - 10 * k : r + k], D); },
  by(q, D, s, from) {
    q.title = `Count by ${s}s`; q.from = from; q.want = range(1, 3, (i) => String(from + i * s));
    const not = (v) => v > from && (v - from) % s && v <= 1000;
    q.more = beside(q, 3, { 2: [1, 3, 5, 7], 5: [6, 1, 12, 20 + 1], 10: [10 - ones(from) || 5, 11, 15, 1], 25: [20, 30, 60, 80], 100: [10, 110, 50, 101] }[s].map((d) => from + d).filter(not), around(from + s, D).filter(not), D);
  },
  gapplus(q, D, a, c) { q.title = `${a} + ? = ${c}`; const r = c - a; one(q, r, 4, [ones(c) < ones(a) ? column(c, a, (x, y) => Math.abs(x - y)) : r + 10, a + c < 200 ? a + c : r - 10, r + 10, r - 1, r + 1], D); },
  gaptake(q, D, b, c) { q.title = `? ${MINUS} ${b} = ${c}`; const r = b + c; one(q, r, 4, [Math.abs(c - b) || r - 10, r - 10, r + 10, r - 1, r + 1], D); },
  gapfrom(q, D, c, a) { q.title = `${c} ${MINUS} ? = ${a}`; const r = c - a; one(q, r, 4, [ones(c) < ones(a) ? column(c, a, (x, y) => Math.abs(x - y)) : r + 10, a + c < 200 ? a + c : r - 10, r + 10, r - 1, r + 1], D); },
  order(q, D, ...l) { q.title = 'Small to big'; q.want = l.sort((a, b) => a - b).map(String); },
  clock(q, D, h, m) {
    q.title = 'What time is it?'; const t = (x, y) => `${(x + 11) % 12 + 1}:${String((y + 60) % 60).padStart(2, '0')}`;
    q.want = [t(h, m)]; q.more = beside(q, 3, [t(m / 5, (h % 12) * 5), t(m >= 30 ? h + 1 : h - 1, m), t(h, m / 5), t(h, m + 5), t(h, m - 5)], [t(h, m + 10), t(h + 2, m)], D);
  },
  coins(q, D, a, b, c, d) { q.title = 'How many cents?'; const r = a * 25 + b * 10 + c * 5 + d; one(q, r, 4, [b === c ? r + 5 : a * 25 + b * 5 + c * 10 + d, a ? r - 5 * a : r + 10, r - 5, r + 5, r + 10, r - 10], D); },

  times(q, D, a, b) { q.title = `${a} ${TIMES} ${b} = ?`; product(q, a, b, D); },
  groups(q, D, a, b) { q.title = `${a} groups of ${b}`; product(q, a, b, D); },
  again(q, D, a, b) { q.title = `${Array(a).fill(b).join(' + ')} = ?`; product(q, a, b, D); },
  divide(q, D, p, d) { q.title = `${p} ${OVER} ${d} = ?`; const r = p / d; one(q, r, 4, r > 10 ? [r - 10 + Math.floor(r / 10), r + 1, r - 1, r + 10, r - 2, r + 2] : [r + 1, r - 1, d, p - d < 100 ? p - d : 0, r + 2, r - 2], D, around(r, D, [1, -1, 2, -2, 3, -3, 4, 5, 6, 7])); },
  hole(q, D, a, p) { q.title = `${a} ${TIMES} ? = ${p}`; const r = p / a; one(q, r, 4, [r + 1, r - 1, p - a < 100 ? p - a : 0, a, r + 2], D, around(r, D, [1, -1, 2, -2, 3, -3, 4, 5, 6, 7])); },
  holeleft(q, D, a, p) { ASK.hole(q, D, a, p); q.title = `? ${TIMES} ${a} = ${p}`; },
  only(q, D, k, lo) {
    q.title = `Count by ${k}s: which do you hit?`; q.way = 'any'; q.need = 3; q.from = k; q.want = [];
    for (const v of D.mix(range(lo, lo + 5).map((i) => i * k))) if (q.want.length < 3 && !q.want.some((w) => v > 9 && flip(+w) === v)) q.want.push(String(v));
    const not = (v) => v % k && v > 1 && v < 100, w = +q.want[0];
    // 13 is no 3, though it has one in it.
    q.more = beside(q, 3, D.mix([10 + k, 20 + k, 40 + k, 50 + k].filter(not)).concat(around(w, D).filter(not).slice(0, 2)), q.want.flatMap((v) => around(+v, D)).filter(not), D);
  },
  round(q, D, n, u) {
    q.title = `${n} to the nearest ${u}`; const lo = Math.floor(n / u) * u, r = n % u * 2 >= u ? lo + u : lo, other = 2 * lo + u - r;
    one(q, r, 3, [other, Math.round(n / (110 - u)) * (110 - u), r + u, r - u], D, [r + 2 * u, r + 3 * u]);
  },
  most(q, D, ...l) { q.title = 'Which is the greatest?'; l = [...l].map(String).sort((a, b) => valueOf(b) - valueOf(a)); q.want = [l[0]]; q.more = l.slice(1); q.all = l; },
  same(q, D, a, b) {
    q.title = `Same as ${a}`; const [n, d] = frac(a), [m, e] = frac(b); q.want = [b];
    const sane = ([x, y]) => x > 0 && y > x && y <= 12 && `${x}/${y}`;
    q.more = beside(q, 3, [[n + e - d, e], [n, e], [m, e + (d > e ? 1 : 2)], [m + 1, e], [m - 1, e], [n + 1, d + 1]].map(sane).filter(Boolean), [[2, 3], [1, 5], [3, 4], [2, 5], [1, 6]].map(sane), D);
  },
  piece(q, D, f, d) { const [n, e] = frac(f), k = d / e, r = n * k; q.title = `${f} = ?/${d}`; one(q, r, 4, [n + d - e, n, k, r + 1, r - 1], D, around(r, D, [1, -1, 2, -2, 3, -3, 4, 5, 6, 7])); },
  floor(q, D, a, b) { q.title = `${a} by ${b}: how many squares?`; const r = a * b; one(q, r, 4, [2 * (a + b), a + b, r + a, r - a, r + b, r - b], D); },

  factors(q, D, n) {
    q.title = `Find factors of ${n}`; q.way = 'any'; q.need = 3; q.from = n;
    q.want = D.mix(inside(n)).slice(0, 3).sort((a, b) => a - b).map(String);
    const not = (v) => v > 1 && n % v && v < n;
    q.more = beside(q, 3, D.mix(range(3, 12).filter(not)).slice(0, 4).concat(around(Math.round(n / 2), D).filter(not).slice(0, 1)), D.mix(range(3, 20).filter(not)), D);
  },
  oneprime(q, D, p) { q.title = 'Which one is prime?'; q.want = [String(p)]; q.more = beside(q, 4, D.mix(MUST.filter((v) => Math.abs(v - p) < 26)).concat([1]), D.mix(MUST), D); },
  primes(q, D, lo) {
    q.title = 'Find the primes'; q.way = 'any'; q.need = 3;
    q.want = D.mix(range(lo, lo + 30).filter(isPrime)).slice(0, 3).map(String);
    q.more = beside(q, 3, D.mix(MUST.filter((v) => v >= lo && v <= lo + 30)), D.mix(MUST), D);
  },
  fracplus(q, D, x, y) { const [a, d] = frac(x), [b] = frac(y), r = a + b; q.title = `${x} + ${y} = ?`; q.want = [`${r}/${d}`]; q.more = beside(q, 3, [`${r}/${2 * d}`, r + 1 < d && `${r + 1}/${d}`, `${r - 1}/${d}`, a !== b && `${Math.abs(a - b)}/${d}`], [`${r}/${d + 2}`, `${r}/${d + 1}`], D); },
  fractake(q, D, x, y) { const [a, d] = frac(x), [b] = frac(y), r = a - b; q.title = `${x} ${MINUS} ${y} = ?`; q.want = [`${r}/${d}`]; q.more = beside(q, 3, [a + b < d ? `${a + b}/${d}` : `${r + 1}/${d}`, `${r + 1}/${d}`, r > 1 && `${r - 1}/${d}`, `${r}/${2 * d}`], [`${r + 2}/${d}`, `${r}/${d + 2}`, `${r}/${d + 1}`], D); },
  dec(q, D, f) { const [n, d] = frac(f); q.title = `${f} = ?`; const r = plainly(n * 1000 / d); q.want = [r]; q.more = beside(q, 3, d === 10 ? [`0.0${n}`, `${n}.1`, `1.${n}`, `0.1${n}`] : n < 10 ? [`0.${n}`, `${n}.1`, `1.0${n}`, `0.1${n}`] : [plainly(n * 100), `0.0${tens(n)}`, `1.${n}`, `0.${ones(n)}${tens(n)}`], [`0.${ones(n + 1) || 2}`, `0.0${ones(n + 2) || 3}`, `${n}.0`], D); },
  undec(q, D, x) { const n = exact(x, 10); q.title = `${x} = ?`; q.want = [`${n}/10`]; q.more = beside(q, 3, [`${n}/100`, n > 1 && `1/${n}`, `10/${n}`, `${n}/${n + 1}`], [n < 9 && `${n + 1}/10`, `${n + 1}/20`, `${n}/12`], D, (s) => valueOf(s) !== 1); },

  ops(q, D, f, a, b, c) {
    const at = { a, b, c }, put = (x) => signs(f).replace(/[abc]/g, (k) => at[k]); q.title = `${put(f)} = ?`; q.form = f;
    const V = { 'a+bxc': [a + b * c, (a + b) * c], '(a+b)xc': [(a + b) * c, a + b * c], 'axb+c': [a * b + c, a * (b + c)], 'ax(b+c)': [a * (b + c), a * b + c], 'a-bxc': [a - b * c, (a - b) * c], '(a-b)xc': [(a - b) * c, a - b * c] }[f];
    one(q, V[0], 4, [V[1] > 0 ? V[1] : V[0] + c, a + b + c, V[0] + 1, V[0] - 1, V[0] + 10, V[0] - c], D);
  },
  decplus(q, D, x, y) {
    x = String(x); y = String(y); q.title = `${x} + ${y} = ?`; const r = exact(x) + exact(y), [w, f] = x.split('.').map(Number), [v, g] = y.split('.').map(Number);
    q.want = [plainly(r)];
    const t = y.length === x.length ? [`${w + v}.${f + g}`, plainly(r - 1000), plainly(r + 1000), plainly(r + 100), plainly(r - 100)] : [`${w + v}.${f + g}`, plainly(exact(x) + g * 100), plainly(r + 100), plainly(r - 100)];
    q.more = beside(q, 3, t.filter((s) => s.length < 5 && !/^-|^0$/.test(s)), [plainly(r + 200), plainly(r + 2000)], D);
  },
  dectake(q, D, x, y) {
    x = String(x); y = String(y); q.title = `${x} ${MINUS} ${y} = ?`; const a = exact(x, 10), b = exact(y, 10), r = a - b;
    q.want = [plainly(r, 10)]; q.more = beside(q, 3, [ones(a) < ones(b) ? dot(column(a, b, (p, k) => Math.abs(p - k))) : dot(r + 10), dot(r + 10), r > 11 && dot(r - 10), dot(r + 1), r > 2 && dot(r - 1)].filter(Boolean), [dot(r + 2), dot(r + 20)], D);
  },
  part(q, D, f, n) { const [a, d] = frac(f), k = n / d, r = a * k; q.title = `${f} of ${n} = ?`; one(q, r, 4, [a > 1 ? k : n - k, n - r, r + k < n ? r + k : r - 1, n - d, r + 1, r - 1], D); },
  up(q, D, x, by) { q.title = `${x} ${TIMES} ${by} = ?`; const r = exact(x) * by; q.want = [plainly(r)]; q.more = beside(q, 3, [by === 100 ? plainly(r / 10) : r * 10 < 1e7 ? plainly(r * 10) : plainly(r / 100), `${x}0`, plainly(exact(x) / 10), r * 10 < 1e7 && plainly(r * 10)].filter((s) => s && s.length < 5), [plainly(r + 1000), plainly(r + 10000), plainly(r + 2000)].filter((s) => s.length < 5), D); },
  down(q, D, x, by) { q.title = `${x} ${OVER} ${by} = ?`; const n = exact(x), r = n / by; q.want = [plainly(r)]; q.more = beside(q, 3, [by === 100 ? plainly(r * 10) : Number.isInteger(r / 10) ? plainly(r / 10) : plainly(r * 100), n * by < 1e7 && plainly(n * by), plainly(r * 100), Number.isInteger(r / 10) && plainly(r / 10)].filter((s) => s && s.length < 5), [plainly(n), plainly(n * 2), plainly(r * 1000)].filter((s) => s.length < 5), D); },
  cubes(q, D, a, b, c) { q.title = `${a} by ${b} by ${c}: how many cubes?`; const r = a * b * c; one(q, r, 4, [a * b + c, a + b + c, a * b, r - a * b, r + a * b, r - 1], D); },

  spell(q, D, w) {
    const e = SPELL.get(w); q.title = 'Spell it'; q.word = w; q.want = [...e.parts]; q.more = [e.trap];
    // And two letters that are not in it, and look like nothing that is.
    for (const c of D.mix('abcdefghiklmnoprstuvwy'.split(''))) if (q.more.length < 3 && ![...q.want, ...q.more].some((x) => alike(x, c))) q.more.push(c);
  },
  two(q, D, w) { const e = TWO.get(w); q.title = 'Two words in one'; q.word = w; q.want = [...e.parts]; q.more = [...e.beside]; },
  opposite(q, D, w) { word(q, `The opposite of ${quotes(w)}`, OPPOSITE.get(w), D); },
  plural(q, D, w) { word(q, `one ${w}, two ?`, PLURAL.get(w), D); },
  past(q, D, w) { const e = PAST.get(w); word(q, `Today I ${w}. Yesterday I ___.`, { right: e.right, beside: [...e.beside, w] }, D); },
  sound(q, D, w, i) { const e = SOUND.get(`${w}:${i}`); word(q, e.text, e, D); },
  affix(q, D, w) { const e = AFFIX.get(w); word(q, e.clue, { right: w, beside: e.beside }, D); },
  same(q, D, a, b) { b === undefined ? word(q, `Means the same as ${quotes(a)}`, SAME.get(a), D) : SAMEFRAC(q, D, a, b); },
  short(q, D, w) { word(q, `${w} = ?`, SHORT.get(w), D); },
  chunks(q, D, w) { const e = CHUNKS.get(w), other = D.mix([...CHUNKS.values()]).flatMap((x) => x.parts).filter((p) => p.length > 1 && ![...e.parts, e.trap].some((x) => x.includes(p) || p.includes(x))); q.title = 'Put it together'; q.word = w; q.want = [...e.parts]; q.more = [e.trap, other[0]]; },
  tricky(q, D, w) { gap(q, TRICKY.get(w), D); },
  hard(q, D, w) { gap(q, HARD.get(w), D); },
  strong(q, D, w) { const e = STRONG.get(w); word(q, e.big ? `Much bigger than a ${w}` : `Much ${w === 'small' ? 'smaller' : 'more'} than ${quotes(w)}`, e, D); },
  root(q, D, w) {
    const e = ROOTS.get(w), all = [...ROOTS.values()].filter((x) => x.kin !== e.kin && !e.not.includes(x.means));
    q.title = `${quotes(w)} in \u201c${e.words[0]}\u201d means ?`; q.want = [e.means];
    const more = []; for (const x of D.mix(all)) if (more.length < 3 && !more.some((m) => m.kin === x.kin)) more.push(x); q.more = more.map((x) => x.means);
  },
  parts(q, D, w) { const e = PARTS.get(w); q.title = e.clue; q.word = w; q.want = [...e.parts]; q.more = [...e.beside]; },
  belongs(q, D, w, i) { const e = BELONGS.get(`${w}:${i}`); word(q, e.text, e, D); },

  mem(q, D, n) { q.title = 'Find them'; const all = D.mix(SHAPE_NAMES); q.want = all.slice(0, n); q.look = [...q.want]; q.more = all.slice(n, n + (n < 5 ? 3 : n < 6 ? 2 : 1)); },
  back(q, D, n) { ASK.mem(q, D, n); q.title = 'Now backwards'; q.want.reverse(); q.back = true; },
  tally(q, D, ...l) { q.title = 'How many in all?'; q.look = l.map(String); const r = l.reduce((a, b) => a + b); one(q, r, 4, [r - l.at(-1), r + 1, r - 1, r - l[0], r + 2, r - 2], D); },
};
const SAMEFRAC = (q, D, a, b) => {
  q.title = `Same as ${a}`; const [n, d] = frac(a), [m, e] = frac(b); q.want = [b];
  const sane = ([x, y]) => x > 0 && y > x && y <= 12 && `${x}/${y}`;
  // Who takes as much from the top as from the bottom; who changes only one of the two.
  q.more = beside(q, 3, [[n + e - d, e], [n, e], [m + 1, e], [m - 1, e], [m, d], [n + 1, d + 1]].map(sane).filter(Boolean), [[2, 3], [1, 5], [3, 4], [2, 5], [1, 6]].map(sane), D);
};

/** What lies about for a hundred: two that fill it, some that fit, and some that are too much. Tens and fives. */
function pile(left, D) {
  const o = [], add = (v) => { if (v > 0 && v < 100 && v % 5 === 0 && !o.includes(v)) o.push(v); };
  let k = Math.max(5, Math.min(left - 5, 5 * Math.round(left / 5 * (0.3 + D.rnd() * 0.4))));
  if (k * 2 === left) k -= 5;                                  // there is only one of each
  if (left > 10) { add(k); add(left - k); } else add(left);
  add(left + 10); add(left + 5); add(left > 10 ? left - 10 : 15);
  for (const v of D.mix(range(1, 12, (i) => i * 5))) if (o.length < 6) add(v);
  return o.map(String);
}

/** Is this one of the numbers that end exactly in the middle? */
export const middle = (id) => { const [w, n, u] = id.split(':'); return w === 'round' && n % u * 2 === +u; };
/** Words that somebody reads; figures and pictures are looked at. */
const arg = (x) => (/^-?\d+$/.test(x) ? +x : x);

/** One question, with what lies about for it. */
export function pose(id, D) {
  const [what, ...a] = id.split(':'), q = { id, what, way: 'row', title: '', want: [], more: [], need: 0, total: 0 };
  ASK[what](q, D, ...a.map(arg));
  if (!q.need) q.need = q.want.length;
  return q;
}

/* ------------------------------------------------ what the card says, and when
 * When it has been found: the line that is to be taken home. '' where what was found
 * stands on the card anyway. */
export function factOf(q) {
  const [what, ...s] = q.id.split(':'), r = q.want[0], n = s.map(Number), t = q.title.replace(/[?]/, () => r), and = (l) => l.slice(0, -1).join(', ') + ' and ' + l.at(-1);
  switch (what) {
    case 'make': return `${[...q.start, ...q.got].join(' + ')} = ${q.goal}`;
    case 'built': return `${q.title} = ${r}`;
    case 'shift': return `${q.title} is ${r}`;
    case 'by': return [q.from, ...q.want].join(', ');
    case 'order': return q.want.join(' < ');
    case 'clock': return `It is ${r}`;
    case 'coins': return `${r} cents`;
    case 'groups': return `${n[0]} groups of ${n[1]} = ${r}`;
    case 'only': return `${and([...q.got].sort((a, b) => a - b))} are multiples of ${q.from}`;
    case 'round': return `${q.title} is ${r}`;
    case 'most': return `${r} is the greatest`;
    case 'same': return s.length > 1 ? `${s[0]} = ${r}` : `${s[0]} and ${r}`;
    case 'piece': return q.title.replace('?', r);
    case 'floor': return `${n[0]} ${TIMES} ${n[1]} = ${r} squares`;
    case 'factors': return `${and([...q.got].sort((a, b) => a - b))} go into ${q.from}`;
    case 'oneprime': return `${r} is prime`;
    case 'primes': return `${and([...q.got].sort((a, b) => a - b))} are prime`;
    case 'cubes': return `${n.join(` ${TIMES} `)} = ${r} cubes`;
    case 'opposite': return `${s[0]} and ${r}`;
    case 'plural': return `one ${s[0]}, two ${r}`;
    case 'past': case 'sound': case 'belongs': return q.title.replace('___', r);
    case 'affix': return `${r}: ${q.title}`;
    case 'strong': return `${s[0]} and ${r}`;
    case 'root': return `${quotes(s[0])} means ${r}`;
    case 'parts': return `${s[0]}: ${q.title}`;
    case 'tricky': case 'hard': case 'spell': case 'two': case 'chunks': case 'mem': case 'back': return '';
    case 'tally': return `${s.join(' + ')} = ${r}`;
    default: return t;
  }
}

const leaves = (n, d) => `${n} ${OVER} ${d} leaves ${n % d}`;
const HOW = { clock: 1, built: 1, by: 1, order: 1, only: 1, round: 1, most: 1, same: 1 };
/** When it was not that one: what it is, or what it is too much for. Never that it is wrong. */
export function sayOf(q, sign) {
  const [what, ...s] = q.id.split(':'), v = +sign, far = (n, m) => `${m} is ${Math.abs(n - m)} away`;
  if (what === 'mem' || what === 'back') return 'Look again';
  if (what === 'only') return leaves(v, q.from);
  if (what === 'factors') return leaves(q.from, v);
  if (what === 'oneprime' || what === 'primes') { const d = range(2, 9).find((k) => v % k === 0 && v > k); return v === 1 ? '1 has only one factor: not prime' : `${v} = ${d} ${TIMES} ${v / d}`; }
  if (what === 'round') return v % s[1] ? `${v} is not a ${+s[1] === 100 ? 'hundred' : 'ten'}` : middle(q.id) ? 'In the middle: go up' : far(s[0], v);
  if (what === 'most') return 'Another one is greater';
  if (what === 'by') return `That is ${v - (q.got.length ? +q.got.at(-1) : q.from)} more`.replace(/ -\d+ more/, ` ${sign}`);
  if (what === 'same' && s.length > 1) return `${sign} is ${valueOf(sign) > valueOf(s[0]) ? 'more' : 'less'}`;
  if ((what === 'sound' || what === 'belongs') && GLOSS.has(sign)) return `${sign}: ${GLOSS.get(sign)}`;
  // A word that there is, only not for yesterday: what it is for.
  if (what === 'past' && HAVE.has(sign)) { const l = `${quotes(sign)} needs have: I have ${sign}`; return l.length < 39 ? l : `It needs have: I have ${sign}`; }
  if (what === 'affix' || what === 'short' || what === 'plural' || what === 'past' || !(valueOf(sign) >= 0) || HOW[what]) return `That is ${/\d/.test(sign) ? sign : quotes(sign)}`;
  return `${sign} is too ${valueOf(sign) > valueOf(q.want[0]) ? 'much' : 'little'}`;
}

/** The part of a word that has a meaning in this one: ["tele", ...]. The longest that fits, or biology would begin with two. */
export const rootOf = (part) => [...ROOTS].filter(([k]) => part.startsWith(k)).sort((x, y) => y[0].length - x[0].length)[0];

/** How the line on the card says it, where it is another word than the one that is learned. */
const SAID = { heat: 'hot', small: 'tiny' };
/** The round part of a division that is easy to see: 84 is 60 and the rest, and 10 would leave too much of it. */
export const easy = (r) => (+r > 20 ? 20 : 10);
/** Do the two that are the most begin alike, 0.63 and 0.61? Then it is not the tenths that tell. */
export const tied = (l) => { const t = l.map((x) => exact(x, 100)).sort((x, y) => y - x); return tens(t[0]) === tens(t[1]); };
/** The first help after a miss: the step that was missed, in a few words. The second is a picture of it: ui/learnHelp.js. */
export function hintOf(q) {
  const [what, ...s] = q.id.split(':'), n = s.map(Number), [a, b, c] = n, r = q.want[0];
    switch (what) {
    case 'add':
      if (+r <= 20) return +r <= 10 || a === 10 || b === 10 ? `${Math.max(a, b)}, and ${Math.min(a, b)} more` : `${Math.max(a, b)} + ${10 - Math.max(a, b)} is 10, then ${+r - 10} more`;
      if (ones(a) + ones(b) > 9) return `${ones(a)} + ${ones(b)} is ${ones(a) + ones(b)}: carry the 1`;
      if (a > 99 && tens(a) + tens(b) < 10) return 'Ones, then tens, then hundreds';
      if (+r > 100 && tens(a) + tens(b) > 9) return `${tens(a)} ten${tens(a) === 1 ? '' : 's'} + ${tens(b)} ten${tens(b) === 1 ? '' : 's'}: carry the 1`;
      return 'Ones first, then the tens';
    case 'take':
      if (a <= 20) return a > 10 && +r < 10 && b < 10 ? `${a} ${MINUS} ${a - 10} is 10, then take ${b - a + 10} more` : `${b} and what make ${a}?`;
      // 402: there is no ten that could be broken.
      if (ones(a) < ones(b)) return a > 99 && !tens(a) ? 'No tens to break: break a hundred first' : `${ones(a)} is less than ${ones(b)}: break a ten`;
      if (a > 100 && tens(a) < tens(b)) return `${tens(a)} ten${tens(a) === 1 ? ' is not enough' : 's are too few'}: break a hundred`;
      return a > 99 ? 'Ones, then tens, then hundreds' : 'Ones first, then the tens';
    case 'make': { const left = q.goal - q.total; return left > 10 ? `${left} more to go. Which stones make ${left}?` : `${left} more to go`; }
    case 'built': return b && c ? 'Hundreds, tens, ones: in that order' : `No ${b ? 'ones' : 'tens'}: put a 0 in the ${b ? 'ones' : 'tens'} place`;
    case 'shift': {
      // 10 more than 395: it is not only the tens that change, and the hint must not say so.
      const u = Math.abs(b), w = u === 1 ? 'one' : 'ten', up = u === 1 ? 'ten' : 'hundred', d = Math.floor(a / u) % 10;
      if (u === 1 && b > 0 && a % 100 === 99) return '99 and 1 more is 100: a new hundred';
      if (u === 1 && b < 0 && a % 100 === 0) return 'No ones and no tens: break a hundred';
      if (u < 100 && b > 0 && d === 9) return `9 ${w}s and 1 more: a new ${up}`;
      if (u < 100 && b < 0 && d === 0) return `No ${w}s to take: break a ${up}`;
      return `Only the ${{ 1: 'ones', 10: 'tens', 100: 'hundreds' }[Math.abs(b)]} go ${b > 0 ? 'up' : 'down'} by 1`;
    }
    case 'by': return `${a} more every time`;
    case 'gapplus': return `How far from ${a} to ${b}?`;
    case 'gapfrom': return `How far from ${b} to ${a}?`;
    case 'gaptake': return `Put the ${a} back again`;
    case 'order': return 'Small to big: hundreds first';
    case 'clock': return `Short hand: ${b >= 30 ? `not yet ${a % 12 + 1}` : `past ${a}`}. Long hand: count by 5s`;
    case 'coins': return 'Start with the coins worth the most';
    case 'times': if (b > 10) return `${a} ${TIMES} ${b - ones(b)}, then ${a} ${TIMES} ${ones(b)}`; if (a > 10) return `${a - ones(a)} ${TIMES} ${b}, then ${ones(a)} ${TIMES} ${b}`; return b > 2 ? `${a} ${TIMES} ${b - 1} is ${a * (b - 1)}, and ${a} more` : `${a} + ${a}`;
    case 'groups': case 'again': return `Count by ${b}s, ${a} times`;
    case 'divide': return +r > 10 ? `${b * easy(r)} ${OVER} ${b} is ${easy(r)}. And the rest?` : `${b} times what is ${a}?`;
    case 'hole': case 'holeleft': return `Count by ${a}s to ${b}`;
    case 'only': return `Count by ${a}s: ${a}, ${2 * a}, ${3 * a}\u2026`;
    case 'round': { const lo = Math.floor(a / b) * b; return middle(q.id) ? 'In the middle: go up' : `${lo} or ${lo + b}: which is nearer?`; }
    case 'most': return /\//.test(s[0]) ? (s[0].split('/')[1] === s[1].split('/')[1] ? 'Same-size pieces: which has more of them?' : 'Fewer pieces means bigger pieces') : tied(s) ? 'Same tenths: look at the hundredths' : 'Look at the tenths first';
    case 'same': {
      if (s.length < 2) return `What is another word for ${quotes(s[0])}?`;
      const [x, y] = frac(s[0]), [z, w] = frac(s[1]), k = gcd(x, y);
      if (w % y === 0 && z === x * (w / y)) return 'Multiply top and bottom by the same number';
      if (y % w === 0 && x === z * (y / w)) return 'Divide top and bottom by the same number';
      // From 3/6 to 4/8 no number goes: both are a half, and that is the way.
      return `${s[0]} is ${x / k}/${y / k}. Find another ${x / k}/${y / k}`;
    }
    case 'piece': { const [d, e] = frac(s[0]); return `${e} ${TIMES} ${b / e} is ${b}, so ${d} ${TIMES} ${b / e} on top`; }
    case 'floor': return `Row by row: ${b}, ${2 * b}, ${3 * b}\u2026`;
    case 'factors': return `What times what is ${a}?`;
    case 'oneprime': case 'primes': return 'Exactly two factors: 1 and itself';
    case 'fracplus': case 'fractake': return `${s[0].split('/')[1]} stays at the bottom`;
    case 'dec': return s[0].endsWith('/10') ? 'Tenths: first place after the decimal point' : 'Hundredths: second place after the decimal point';
    case 'undec': return 'After the decimal point: tenths';
    case 'ops': { const f = s[0], [x, y, z] = s.slice(1); return f.includes('(') ? `Parentheses first: ${f.startsWith('(') ? `${x} ${f.includes('-') ? MINUS : '+'} ${y}` : `${y} + ${z}`}` : `Times first: ${f.startsWith('ax') ? `${x} ${TIMES} ${y}` : `${y} ${TIMES} ${z}`}`; }
    case 'decplus': case 'dectake': return `Line up the decimal points, then ${what === 'decplus' ? 'add' : 'subtract'}`;
    case 'part': { const [x, y] = frac(s[0]); return x > 1 ? `${b} ${OVER} ${y} is ${b / y}. Take that ${x} times` : `${b} ${OVER} ${y}`; }
    case 'up': return `Every digit moves ${+s[1] === 10 ? 'one place' : 'two places'} left`;
    case 'down': return `Every digit moves ${+s[1] === 10 ? 'one place' : 'two places'} right`;
    case 'cubes': return `One layer: ${a} ${TIMES} ${b}`;
    case 'spell': return 'Say it slowly';
    case 'two': return 'Say it slowly: two words';
    case 'opposite': return 'Opposite: the other way around';
    case 'plural': return r === s[0] ? 'This one stays as it is' : /ies$/.test(r) ? 'The y turns into ies' : /ves$/.test(r) ? `The ${/fe$/.test(s[0]) ? 'fe' : 'f'} turns into ves` : /oes$/.test(r) ? 'After this o comes es' : r === 'children' ? 'No s: it has its own ending' : /es$/.test(r) && !/e$/.test(s[0]) ? 'It needs es, or you cannot say it' : /s$/.test(r) ? 'Only an s' : 'No s: it changes inside';
    case 'past': return s[0] === 'feed' ? 'It gets shorter, not longer' : 'No -ed here: the word itself changes';
    case 'sound': return 'Read every letter. Which word fits?';
    case 'affix': return /^un/.test(s[0]) ? (/^not /.test(q.title) ? 'un- means not' : 'un- turns it around') : /^re/.test(s[0]) ? 're- means again' : /ful$/.test(s[0]) ? '-ful means full of' : '-less means without';
    case 'short': return s[0] === 'will not' ? 'Odd one: will turns into wo' : "Put ' where letters are missing";
    case 'chunks': return `Say it slowly. ${q.want.length} parts`;
    case 'tricky': case 'hard': return `${q.part.length === 1 ? 'One letter goes' : `${q.part.length} letters go`} there`;
    case 'strong': return `Which one is the ${/bigger/.test(q.title) ? 'biggest' : /smaller/.test(q.title) ? 'smallest' : 'most'}?`;
    case 'root': return s[0] === 'hexa' ? 'Count the sides of a hexagon' : `Think of ${quotes(ROOTS.get(s[0]).words[1])}`;
    case 'parts': {
      // Of the two parts the one that is asked for.
      const e = PARTS.get(s[0]), l = e.parts.map(rootOf).filter(Boolean), k = l.find(([, x]) => e.clue.includes(x.means) || e.clue.includes(SAID[x.means])) || l[0];
      return k && e.parts[0] !== 're' ? `${k[0]}: ${k[1].means}` : 're: again';
    }
    case 'belongs': return { its: "it's is short for it is", "it's": "it's is short for it is", your: "you're is short for you are", "you're": "you're is short for you are", whose: "who's is short for who is", "who's": "who's is short for who is" }[s[0]] || (s[0] === "they're" ? "they're is short for they are" : 'their means it belongs to them');
    case 'mem': return 'Say the names';
    case 'back': return 'The last one first';
    // All of them, for they are shown once and never again.
    case 'tally': return `${s[0]} + ${s[1]} is ${a + b}, then ${s.slice(2).map((v) => `+ ${v}`).join(' ')}`;
    default: return '';
  }
}

/** Something to ask at the table, made out of what was practised. */
export function dinnerOf(q) {
  const [what, ...s] = q.id.split(':'), [a, b, c] = s.map(Number);
  switch (what) {
    case 'make': return { ask: `${q.start.join(' + ')} + ? = 100` };
    case 'clock': return { ask: `Where are the hands at ${q.want[0]}?` };
    case 'coins': return { ask: `Which coins make ${q.want[0]} cents?` };
    case 'order': return { ask: `Small to big: ${s.join(', ')}` };
    case 'by': return { ask: `Count by ${a}s from ${b}` };
    case 'only': return { ask: `Count by ${a}s to ${a * 10}` };
    case 'round': return { ask: `${s[0]}: nearest ${s[1]}?` };
    case 'most': return { ask: `The greatest: ${s.join(', ')}?` };
    case 'floor': return { ask: `${a} rows of ${b}?` };
    case 'factors': return { ask: `What goes into ${a}?` };
    case 'oneprime': case 'primes': return { ask: 'Who knows six primes?' };
    case 'cubes': return { ask: `${a} ${TIMES} ${b} ${TIMES} ${c} = ?` };
    case 'spell': case 'two': case 'chunks': return { ask: 'Spell this:', word: q.word };
    case 'tricky': case 'hard': return { ask: `How do you spell ${quotes(s[0])}?` };
    case 'past': return { ask: `Yesterday I \u2026 (${s[0]})` };
    case 'affix': return { ask: `One word for ${quotes(q.title)}?` };
    case 'sound': case 'belongs': return { ask: q.title.replace('___', '\u2026') };
    case 'parts': return { ask: `What is in ${quotes(s[0])}?` };
    case 'mem': case 'back': return { ask: 'What did you find?', shapes: q.look };
    case 'tally': return { ask: `${s.join(' + ')} = ?` };
    default: return { ask: q.title };
  }
}
