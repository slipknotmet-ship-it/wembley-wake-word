import { lay, turns } from './glyphs.js';

/**
 * learn/stones.js - which stone a sign stands on, and how large.
 *
 * Three of them, all out of the same river: the round pebble for a figure or two or a
 * letter or two, a long one for more than that and for words, and a tall one that
 * stands on its end for a fraction. All that lie about for one question are of one
 * sort, and all of them are written equally large, or the shape of the stone would say
 * which one it is.
 *
 * Only sums in here, so that tools/learn-node.mjs can measure every sign of every
 * question: a figure is never less than 26 dots of the screen high at ten metres from
 * the hand, and a tall letter of a word never less than 18.
 */
/** Half the width and height of a round stone by how many signs are on it. */
const SIZE = [[1.08, 1.10], [1.56, 1.10], [1.66, 1.16]];
/** A 6 and a 9 stand higher: the line under them is half of what they say, and must clear the grass. */
const LINED = [[1.16, 1.24], [1.62, 1.24]];
export const ROUND = 2.5;           // between a circle and a square with soft corners
export const DISH = 0.84;           // how much of the face the enamel takes
const ROOM = DISH * 0.955;
const TALL = 1.47;                  // metres of writing, if it fits
/** Metres a figure has to be high, and a letter in a word. */
export const FIGURE = 1.44, LETTER = 1.02;
/** Half the height of a long stone, and half the width of a tall one. */
const LONG = 1.06, SLIM = 1.06;

export const figures = (s) => /^[\d.:]+$/.test(s);
const inkOf = (g) => [(g.x1 - g.x0) / 2, (g.hi - g.lo) / 2];

/** How large the writing can be on a round stone. */
function fit(g, half) {
  const X = half[0] * ROOM, Y = half[1] * ROOM, [w, h] = inkOf(g);
  // The digit itself is as tall as any other; the line under a 6 comes on top of that.
  return Math.min(TALL / Math.min(h * 2, 1.02), (1.06 / ((w / X) ** ROUND + (h / Y) ** ROUND)) ** (1 / ROUND));
}
function pebble(text) {
  const g = lay(text), wide = g.x1 - g.x0, base = turns(text) ? LINED[wide > 0.8 ? 1 : 0] : SIZE[wide > 1.75 ? 2 : wide > 0.8 ? 1 : 0];
  // A 44 is broader than an 11. Its stone is that much larger, so that it is no harder to read.
  const grow = text.length > 2 ? 1 : Math.max(1, Math.min(1.12, TALL / Math.min(g.hi - g.lo, 1.02) / fit(g, base)));
  const half = [base[0] * grow, base[1] * grow];
  return { em: fit(g, half), unit: half, more: [0, 0], half };
}
/** How much longer than it is high, so that this much writing ends where its round end begins. */
const along = (ink, high, unit) => Math.max(0, ink + 0.10 - unit * ROOM * Math.max(0.15, 1.06 - Math.min(1, high / (unit * ROOM)) ** ROUND) ** (1 / ROUND));

/** What all the signs of one question are put on: 'round', 'long' or 'tall', and how large is written on it. */
export function dressOf(signs) {
  if (signs.some((s) => s.includes('/'))) return { sort: 'tall', em: 2.18 };
  const ok = (s) => pebble(s).em * lay(s).k >= (figures(s) ? FIGURE : LETTER);
  if (signs.every((s) => s.length < 4 && ok(s)) || signs.every((s) => lay(s).fill.length)) return { sort: 'round', em: 0 };
  // A 6 alone among longer numbers has its line under it, and all the stones are that much higher.
  if (signs.every(figures)) return { sort: 'long', em: TALL, high: signs.some(turns) ? 1.18 : LONG };
  const most = Math.max(...signs.map((s) => lay(s).w));
  return { sort: 'long', em: Math.max(LETTER, Math.min(1.24, 5.6 / most)), high: LONG };
}

/**
 * The stone for one sign: `em` metres to a letter height, `half` its half width and
 * height; `unit` is how large the round stone is that it is made of, and `more` how far
 * that one is pulled apart each way, in its own halves.
 */
export function stoneOf(text, dress) {
  if (dress.sort === 'round') return pebble(text);
  const g = lay(text), [w, h] = inkOf(g), em = dress.em;
  if (dress.sort === 'tall') {
    const u = Math.max(SLIM, w * em / ROOM * (w > 0.6 ? 1.2 : 1.15)), up = Math.max(0, h * em + 0.24 - u * ROOM * 0.84);
    return { em, unit: [u, u], more: [0, up / u], half: [u, u + up] };
  }
  const high = dress.high, out = Math.max(0.12, along(w * em, h * em, high));
  return { em, unit: [high, high], more: [out / high, 0], half: [high + out, high] };
}

/** What a stone takes of the picture, side by side with others, as the camera sees it ten metres on. */
export const AWAY = 15.4;
const GAP = { round: 0.3, long: 0.6, tall: 0.8 };
export const roomOf = (text, dress) => (stoneOf(text, dress).half[0] * 2 + GAP[dress.sort]) / AWAY;
export const roomFor = (signs, dress = dressOf(signs)) => signs.reduce((a, s) => a + roomOf(s, dress), 0);

/**
 * How high the foot of a stone is. It is up to five metres long, and in a street one end of it may lie over
 * the kerb: then it stands on the road, and the sidewalk hides a hand's breadth of the other end. From the
 * middle alone it would hang in the air by as much. `yaw` is which way it looks.
 */
export function footOf(ground, x, z, half, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw); let y = ground(x, z);
  for (const k of [-0.9, -0.45, 0.45, 0.9]) y = Math.min(y, ground(x + c * half * k, z - s * half * k));
  return y;
}
