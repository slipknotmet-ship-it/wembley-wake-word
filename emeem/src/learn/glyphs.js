/**
 * learn/glyphs.js - the numbers, letters and little pictures of Learn mode, as
 * lines that are drawn with a round pen.
 *
 * Written down here and not taken from a font for three reasons. The phone's own
 * font is different on every phone, and a child who is learning to read needs
 * the same a every time: the round one that is written at school, not the one
 * with a roof. A sign cut into a stone needs to know how far every point is from
 * the edge of the cut, which a font does not say. And the card at the top of the
 * screen shows exactly the shapes that lie about in the grass.
 *
 * No three and no DOM in here, so tools/learn-node.mjs can look at all of it.
 *
 * x runs to the right and y runs UP, in the height of a tall letter: 0 is the
 * line the letters stand on, 1 the top of a 7 or an l.
 */

/** Half the width of the pen. Thick, because it is read from fifteen metres off. */
export const PEN = 0.078;

const RAD = Math.PI / 180;
const line = (...p) => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); return o; };
/** From angle a to angle b in degrees, whichever way that is. 0 is to the right. */
const arc = (cx, cy, rx, ry, a, b) => {
  const n = Math.max(6, Math.ceil(Math.abs(b - a) / 15)), o = [];
  for (let i = 0; i <= n; i++) { const t = (a + (b - a) * i / n) * RAD; o.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]); }
  return o;
};
const bend = (x0, y0, x1, y1, x2, y2) => {
  const o = [];
  for (let i = 0; i <= 9; i++) { const t = i / 9, u = 1 - t; o.push([u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2]); }
  return o;
};
const ring = (cx, cy, rx, ry) => arc(cx, cy, rx, ry, 0, 360);
const bowl = () => ring(0.30, 0.325, 0.222, 0.25);

/** Every sign: how wide, and the strokes of it. */
const PENNED = {
  0: [0.62, ring(0.31, 0.50, 0.232, 0.425)],
  1: [0.62, line(0.13, 0.75, 0.34, 0.925, 0.34, 0.075), line(0.12, 0.075, 0.56, 0.075)],
  2: [0.62, [...arc(0.31, 0.68, 0.225, 0.245, 168, -38), [0.075, 0.075], [0.56, 0.075]]],
  3: [0.62, arc(0.29, 0.705, 0.215, 0.22, 138, -90), arc(0.285, 0.28, 0.245, 0.205, 90, -140)],
  4: [0.66, line(0.43, 0.925, 0.075, 0.33, 0.60, 0.33), line(0.45, 0.56, 0.45, 0.075)],
  5: [0.62, line(0.52, 0.925, 0.145, 0.925, 0.105, 0.52), arc(0.29, 0.345, 0.25, 0.27, 138, -148)],
  6: [0.62, bend(0.47, 0.925, 0.10, 0.74, 0.075, 0.335), ring(0.31, 0.325, 0.235, 0.25)],
  7: [0.62, line(0.075, 0.925, 0.55, 0.925, 0.22, 0.075)],
  8: [0.62, ring(0.31, 0.715, 0.190, 0.21), ring(0.31, 0.29, 0.235, 0.215)],
  9: [0.62, bend(0.15, 0.075, 0.52, 0.26, 0.545, 0.665), ring(0.31, 0.675, 0.235, 0.25)],
  a: [0.62, bowl(), line(0.525, 0.575, 0.525, 0.075)],
  b: [0.60, line(0.078, 0.925, 0.078, 0.075), ring(0.30, 0.325, 0.222, 0.25)],
  c: [0.56, arc(0.31, 0.325, 0.232, 0.25, 48, 312)],
  d: [0.60, line(0.522, 0.925, 0.522, 0.075), ring(0.30, 0.325, 0.222, 0.25)],
  e: [0.60, [[0.08, 0.345], [0.525, 0.345], ...arc(0.305, 0.325, 0.225, 0.25, 5, 312)]],
  f: [0.46, [...arc(0.36, 0.755, 0.165, 0.17, 62, 180), [0.195, 0.075]], line(0.05, 0.56, 0.38, 0.56)],
  g: [0.62, bowl(), [[0.525, 0.575], [0.525, -0.08], ...arc(0.305, -0.08, 0.22, 0.165, 0, -148)]],
  h: [0.60, line(0.08, 0.925, 0.08, 0.075), [...arc(0.295, 0.355, 0.215, 0.22, 180, 0), [0.51, 0.075]]],
  i: [0.20, line(0.10, 0.575, 0.10, 0.075), line(0.10, 0.83, 0.10, 0.832)],
  j: [0.36, [[0.26, 0.575], [0.26, -0.10], ...arc(0.10, -0.10, 0.16, 0.145, 0, -110)], line(0.26, 0.83, 0.26, 0.832)],
  k: [0.56, line(0.08, 0.925, 0.08, 0.075), line(0.47, 0.575, 0.09, 0.28), line(0.215, 0.375, 0.49, 0.075)],
  l: [0.30, [[0.09, 0.925], [0.09, 0.19], ...arc(0.205, 0.19, 0.115, 0.115, 180, 275)]],
  m: [0.88, line(0.08, 0.575, 0.08, 0.075), [...arc(0.26, 0.395, 0.18, 0.18, 180, 0), [0.44, 0.075]], [...arc(0.62, 0.395, 0.18, 0.18, 180, 0), [0.80, 0.075]]],
  n: [0.60, line(0.08, 0.575, 0.08, 0.075), [...arc(0.295, 0.355, 0.215, 0.22, 180, 0), [0.51, 0.075]]],
  o: [0.62, ring(0.31, 0.325, 0.235, 0.25)],
  p: [0.60, line(0.078, 0.575, 0.078, -0.26), ring(0.30, 0.325, 0.222, 0.25)],
  q: [0.68, line(0.522, 0.575, 0.522, -0.24, 0.62, -0.16), ring(0.30, 0.325, 0.222, 0.25)],
  r: [0.46, line(0.08, 0.575, 0.08, 0.075), arc(0.275, 0.355, 0.195, 0.22, 180, 48)],
  s: [0.50, [...arc(0.265, 0.450, 0.165, 0.125, 38, 270), ...arc(0.255, 0.200, 0.180, 0.125, 90, -142)]],
  t: [0.44, [[0.19, 0.83], [0.19, 0.20], ...arc(0.315, 0.20, 0.125, 0.125, 180, 290)], line(0.045, 0.575, 0.37, 0.575)],
  u: [0.60, [[0.08, 0.575], ...arc(0.295, 0.295, 0.215, 0.22, 180, 360)], line(0.51, 0.575, 0.51, 0.075)],
  v: [0.56, line(0.065, 0.575, 0.28, 0.075, 0.495, 0.575)],
  w: [0.82, line(0.06, 0.575, 0.22, 0.075, 0.41, 0.52, 0.60, 0.075, 0.76, 0.575)],
  x: [0.56, line(0.08, 0.575, 0.48, 0.075), line(0.48, 0.575, 0.08, 0.075)],
  y: [0.58, line(0.07, 0.575, 0.30, 0.10), line(0.515, 0.575, 0.185, -0.26)],
  z: [0.54, line(0.08, 0.575, 0.46, 0.575, 0.08, 0.075, 0.47, 0.075)],
  '+': [0.62, line(0.06, 0.46, 0.56, 0.46), line(0.31, 0.71, 0.31, 0.21)],
  '-': [0.56, line(0.07, 0.46, 0.49, 0.46)],
  x10: [0.58, line(0.10, 0.65, 0.48, 0.27), line(0.48, 0.65, 0.10, 0.27)],
  '=': [0.60, line(0.07, 0.57, 0.53, 0.57), line(0.07, 0.33, 0.53, 0.33)],
  // A capital with its two bars, or it would be an l.
  I: [0.46, line(0.23, 0.925, 0.23, 0.075), line(0.08, 0.925, 0.38, 0.925), line(0.08, 0.075, 0.38, 0.075)],
  "'": [0.24, line(0.14, 0.925, 0.10, 0.745)],
  // The dots are broader than the pen: 0.45 and 45 are not to be told apart by a speck.
  '.': [0.28, ring(0.14, 0.108, 0.030, 0.030)],
  ':': [0.28, ring(0.14, 0.555, 0.026, 0.026), ring(0.14, 0.145, 0.026, 0.026)],
  '?': [0.56, [...arc(0.28, 0.70, 0.20, 0.215, 165, -40), [0.28, 0.42], [0.28, 0.33]], line(0.28, 0.08, 0.28, 0.082)],
};

/* ------------------------------------------------------------ the pictures
 * For "Remember". Filled shapes, told apart by their outline alone: solid, then
 * what is cut out of it again, then pen strokes over the top.
 */
const spikes = (n, r, q, turn = 90) => { const o = []; for (let i = 0; i < n * 2; i++) { const a = (turn + i * 180 / n) * RAD, k = i % 2 ? q : r; o.push([0.5 + Math.cos(a) * k, 0.5 + Math.sin(a) * k]); } return o; };
const heart = () => { const o = []; for (let i = 0; i < 40; i++) { const t = i / 40 * Math.PI * 2; o.push([0.5 + 0.030 * 16 * Math.sin(t) ** 3, 0.535 + 0.030 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]); } return o; };
const rays = () => { const o = []; for (let i = 0; i < 8; i++) { const a = i * 45 * RAD; o.push(line(0.5 + Math.cos(a) * 0.36, 0.5 + Math.sin(a) * 0.36, 0.5 + Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.45)); } return o; };
/** With a capital each, because a star to remember is a picture, and the word star is four letters. */
const SHAPES = {
  Star: { fill: [spikes(5, 0.53, 0.225)] },
  Heart: { fill: [heart()] },
  Moon: { fill: [[...arc(0.44, 0.5, 0.46, 0.49, 62, 298), ...arc(0.70, 0.5, 0.36, 0.40, 248, 112)]] },
  Sun: { fill: [ring(0.5, 0.5, 0.235, 0.235)], pen: rays() },
  Fish: { fill: [[...bend(0.02, 0.5, 0.34, 0.94, 0.72, 0.53), [0.98, 0.80], [0.90, 0.5], [0.98, 0.20], [0.72, 0.47], ...bend(0.72, 0.47, 0.34, 0.06, 0.02, 0.5)]], cut: [ring(0.25, 0.56, 0.052, 0.052)] },
  Leaf: { fill: [[...bend(0.16, 0.16, 0.08, 0.86, 0.90, 0.94), ...bend(0.90, 0.94, 0.92, 0.16, 0.16, 0.16)]], cut: [[[0.21, 0.175], [0.72, 0.77], [0.175, 0.21]]], pen: [line(0.05, 0.04, 0.17, 0.17)] },
  House: { fill: [line(0.02, 0.50, 0.50, 0.97, 0.98, 0.50, 0.84, 0.50, 0.84, 0.04, 0.16, 0.04, 0.16, 0.50)], cut: [line(0.40, 0.03, 0.40, 0.36, 0.60, 0.36, 0.60, 0.03)] },
  Boat: { fill: [line(0.02, 0.30, 0.98, 0.30, 0.80, 0.05, 0.20, 0.05), line(0.45, 0.98, 0.45, 0.38, 0.06, 0.38), line(0.55, 0.86, 0.55, 0.38, 0.90, 0.38)] },
  Tree: { fill: [line(0.5, 1, 0.74, 0.70, 0.64, 0.70, 0.84, 0.43, 0.72, 0.43, 0.95, 0.15, 0.57, 0.15, 0.57, 0, 0.43, 0, 0.43, 0.15, 0.05, 0.15, 0.28, 0.43, 0.16, 0.43, 0.36, 0.70, 0.26, 0.70)] },
  Cup: { fill: [[[0.06, 0.88], [0.70, 0.88], [0.64, 0.20], ...arc(0.38, 0.20, 0.26, 0.14, 0, -180)]], pen: [arc(0.72, 0.56, 0.19, 0.19, 75, -95)] },
  Key: { fill: [ring(0.27, 0.5, 0.25, 0.27), line(0.45, 0.58, 0.98, 0.58, 0.98, 0.22, 0.86, 0.22, 0.86, 0.42, 0.76, 0.42, 0.76, 0.26, 0.64, 0.26, 0.64, 0.42, 0.45, 0.42)], cut: [ring(0.25, 0.5, 0.10, 0.11)] },
  Bell: { fill: [[[0.06, 0.22], [0.20, 0.36], ...arc(0.50, 0.60, 0.30, 0.34, 180, 0), [0.80, 0.36], [0.94, 0.22]], ring(0.5, 0.95, 0.06, 0.05), ring(0.5, 0.12, 0.11, 0.09)] },
};
export const SHAPE_NAMES = Object.keys(SHAPES);

/** Turned upside down, this one is another one, and there is nothing beside it to say which way is up. Those get a line under them. */
export const turns = (s) => s === '6' || s === '9';

/** A fraction, one over the other: how high a figure of it is, and how thick the pen. */
export const OVER = 0.66;
const OVER_PEN = 0.054;
const put = (o, ch, x, y, k) => { const [w, ...strokes] = PENNED[ch] || PENNED['?']; for (const s of strokes) o.pen.push(s.map(([a, b]) => [a * k + x, b * k + y])); return (w + 0.06) * k; };
const long = (t, k) => [...t].reduce((a, ch) => a + ((PENNED[ch] || PENNED['?'])[0] + 0.06) * k, -0.06 * k);

const laid = new Map();
/**
 * One sign as it is written: `{ w, lo, hi, pen, fill, cut, nib, k }`, in the units
 * above and starting at x = 0. `lo` and `hi` are the bottom and top of the ink, `nib`
 * half the width of the pen, `k` how high a tall letter of it is: 1, but in a fraction.
 */
export function lay(text) {
  const had = laid.get(text);
  if (had) return had;
  const o = { text, w: 1, lo: 0, hi: 1, pen: [], fill: [], cut: [], nib: PEN, k: 1 }, parts = /^(\d+)\/(\d+)$/.exec(text);
  if (SHAPES[text]) Object.assign(o, { fill: SHAPES[text].fill, cut: SHAPES[text].cut || [], pen: SHAPES[text].pen || [] });
  else if (parts) {
    o.nib = OVER_PEN; o.k = OVER;
    const a = long(parts[1], OVER), b = long(parts[2], OVER); o.w = Math.max(a, b, 0.5) + 0.08;
    let x = (o.w - a) / 2; for (const ch of parts[1]) x += put(o, ch, x, 0.79, OVER);
    x = (o.w - b) / 2; for (const ch of parts[2]) x += put(o, ch, x, 0, OVER);
    o.pen.push([[0.03, 0.725], [o.w - 0.03, 0.725]]);
  } else {
    let x = 0;
    for (const ch of PENNED[text] ? [text] : text) x += put(o, ch, x, 0, 1);
    o.w = x - 0.06;
    if (turns(text)) o.pen.push([[0.06, -0.19], [o.w - 0.06, -0.19]]);
  }
  let x0 = 9, x1 = -9; o.lo = 9; o.hi = -9;
  const see = (list, by) => { for (const s of list) for (const [a, b] of s) { x0 = Math.min(x0, a - by); x1 = Math.max(x1, a + by); o.lo = Math.min(o.lo, b - by); o.hi = Math.max(o.hi, b + by); } };
  see(o.pen, o.nib); see(o.fill, 0);
  o.x0 = x0; o.x1 = x1;
  laid.set(text, o);
  return o;
}

const inside = (poly, x, y) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
};
function toLine(s, x, y, closed) {
  let best = 1e9;
  for (let i = closed ? 0 : 1, j = closed ? s.length - 1 : 0; i < s.length; j = i++) {
    const ax = s[j][0], ay = s[j][1], bx = s[i][0] - ax, by = s[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1)));
    const dx = x - ax - bx * t, dy = y - ay - by * t, d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
/** How far a point is from the edge of the ink: below nought is in it. */
export function inkAt(g, x, y) {
  let d = 9;
  for (const p of g.fill) { const e = toLine(p, x, y, true); d = Math.min(d, inside(p, x, y) ? -e : e); }
  for (const p of g.cut) { const e = toLine(p, x, y, true); d = Math.max(d, inside(p, x, y) ? e : -e); }
  for (const p of g.pen) d = Math.min(d, toLine(p, x, y, false) - g.nib);
  return d;
}

/** The same sign for the card: SVG paths, y down, in a box as tall as `box` says. */
export function svgOf(text, { size = 34, ink = '#16233f', paper = '#f3efe4', box = null } = {}) {
  const g = lay(text), pad = 0.04;
  const lo = box ? box[0] : g.lo, hi = box ? box[1] : g.hi;
  const w = g.x1 - g.x0 + pad * 2, h = hi - lo + pad * 2, n = (v) => +v.toFixed(3);
  const d = (s, close) => 'M' + s.map(([x, y]) => `${n(x - g.x0 + pad)} ${n(hi - y + pad)}`).join('L') + (close ? 'Z' : '');
  return `<svg viewBox="0 0 ${n(w)} ${n(h)}" width="${n(size * w / h)}" height="${size}" aria-hidden="true">`
    + g.fill.map((s) => `<path d="${d(s, 1)}" fill="${ink}"/>`).join('')
    + g.cut.map((s) => `<path d="${d(s, 1)}" fill="${paper}"/>`).join('')
    + g.pen.map((s) => `<path d="${d(s)}" fill="none" stroke="${ink}" stroke-width="${g.nib * 2}" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
    + '</svg>';
}

/**
 * The picture of a sign: for `w` by `h` points, `px` of them to a letter height and the
 * sign in the middle, how far each is from the edge of the ink, no further than `far`.
 * It goes along the strokes and not over the points, because a word of nine letters is
 * a hundred strokes and nearly all of its points are near two of them.
 */
export function picture(g, w, h, px, far, into, at = 0) {
  const mx = (g.x0 + g.x1) / 2, my = (g.lo + g.hi) / 2;
  into.fill(far, at, at + w * h);
  if (g.fill.length || g.cut.length) {
    const rx = (g.x1 - g.x0) / 2 + far, ry = (g.hi - g.lo) / 2 + far;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = (i + 0.5 - w / 2) / px, y = (j + 0.5 - h / 2) / px;
      if (Math.abs(x) < rx && Math.abs(y) < ry) into[at + j * w + i] = Math.max(-far, Math.min(far, inkAt(g, x + mx, y + my)));
    }
    return;
  }
  const r = far + g.nib;
  for (const s of g.pen) for (let k = 1; k < s.length; k++) {
    const ax = (s[k - 1][0] - mx) * px + w / 2 - 0.5, ay = (s[k - 1][1] - my) * px + h / 2 - 0.5, bx = (s[k][0] - s[k - 1][0]) * px, by = (s[k][1] - s[k - 1][1]) * px, l = bx * bx + by * by || 1, R = r * px;
    const i0 = Math.max(0, Math.floor(Math.min(ax, ax + bx) - R)), i1 = Math.min(w - 1, Math.ceil(Math.max(ax, ax + bx) + R));
    const j0 = Math.max(0, Math.floor(Math.min(ay, ay + by) - R)), j1 = Math.min(h - 1, Math.ceil(Math.max(ay, ay + by) + R));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const t = Math.max(0, Math.min(1, ((i - ax) * bx + (j - ay) * by) / l)), dx = i - ax - bx * t, dy = j - ay - by * t, d = Math.sqrt(dx * dx + dy * dy) / px - g.nib, o = at + j * w + i;
      if (d < into[o]) into[o] = d;
    }
  }
}
