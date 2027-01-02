/**
 * world/farTown.js - THE SHAPE OF THE TOWN ACROSS THE SAND, and nothing else. To have another
 * town there, write another one of these: world/skyline.js draws whatever triangles it is given.
 *
 * It is the town of the sky over the streets (public/assets/sky/city_front.webp), a mile
 * nearer: a hill of brick houses with a gold dome, a white steeple, a clock tower and a few
 * pale office blocks. That picture was measured in degrees, and FROM metres is where these
 * shapes fill the same degrees. There the one takes over from the other, and nothing may jump.
 *
 * ROW BEHIND ROW. The list runs from the farthest to the nearest, so it can be drawn in that
 * order without asking how deep anything lies. Each row has more air before it than the next,
 * and there is not a hole in it: what you see between two houses is a third. And even the
 * nearest has more than the first real houses have when they come out of the haze before it,
 * or those would look like its ghosts.
 */
export const FROM = 152;
/**
 * How far off the town stands at the moment, for the real houses (world/buildingSkin.js): what is
 * beyond it is behind it. It would cover their walls and not their tops, and roofs would hang there.
 */
export const EDGE = { value: 1e6 };
const EYE = 2.9;
const rad = Math.PI / 180;
/** From degrees in the picture to metres: along, and up. */
const along = (deg) => Math.tan(deg * rad) * FROM;
const up = (deg) => EYE + Math.tan(deg * rad) * FROM;

const BRICK = [0.62, 0.40, 0.33], BROWN = [0.56, 0.44, 0.36], STONE = [0.72, 0.64, 0.55], SLATE = [0.50, 0.52, 0.56];
const WHITE = [1.02, 1.00, 0.97], CHALK = [0.66, 0.66, 0.67], GOLD = [1.18, 0.86, 0.34], OFFICE = [0.80, 0.81, 0.80], GLASS = [0.72, 0.79, 0.84], TREE = [0.40, 0.45, 0.33];
/** What has windows: none, a house's, an office's. */
const NONE = 0, HOUSE = 1, TALL = 2;

/** How far the town goes to either side, before it thins out. */
export const HALF = 265;

/**
 * @returns {{at:number[], tint:number[], more:number[]}} three numbers a corner each: where it
 * is (x, y, which row); its colour; and how much air lies before it, its windows, and the
 * middle of the thing it belongs to, by which skyline.js makes it low toward the ends.
 */
export function farTown() {
  const at = [], tint = [], more = [];
  let seed = 20117, air = 0, row = 0, mid = 0;
  const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 2654435769) >>> 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
  const tri = (c, win, ...p) => { for (let i = 0; i < 6; i += 2) { at.push(p[i], p[i + 1], row); tint.push(c[0], c[1], c[2]); more.push(air, win, mid); } };
  const box = (c, win, x0, x1, y0, y1) => { tri(c, win, x0, y0, x1, y0, x1, y1); tri(c, win, x0, y0, x1, y1, x0, y1); };
  const slope = (c, x0, x1, y0, y1, flat) => { const m = ((x1 - x0) * (1 - flat)) / 2; tri(c, NONE, x0, y0, x1, y0, x1 - m, y1); tri(c, NONE, x0, y0, x1 - m, y1, x0 + m, y1); };
  const dome = (c, x, y, r, h, n = 10) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI, b = ((i + 1) / n) * Math.PI; tri(c, NONE, x, y, x + Math.cos(a) * r, y + Math.sin(a) * h, x + Math.cos(b) * r, y + Math.sin(b) * h); } };
  const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  /** Houses wall to wall from x0 to x1; high(x) is where their walls end. */
  const houses = (x0, x1, high, wide) => {
    for (let x = x0; x < x1;) {
      const w = Math.min(wide * (0.75 + rnd() * 0.7), x1 - x); mid = x + w / 2;
      const c = shade([BRICK, BRICK, BRICK, BROWN, STONE][(rnd() * 5) | 0], 0.88 + rnd() * 0.24), h = high(mid) + (rnd() - 0.5) * 1.8, q = rnd();
      box(c, HOUSE, x, x + w + 0.05, 0, h);
      if (q < 0.45) slope(shade(SLATE, 0.9 + rnd() * 0.2), x, x + w, h, h + 1.7, 0.78); else if (q < 0.6) slope(SLATE, x, x + w, h, h + 2.4, 0.06); else box(shade(c, 0.86), NONE, x, x + w, h, h + 0.5);
      for (let i = 0; i < 2; i++) if (rnd() < 0.75) { const k = x + 0.3 + (w - 1.5) * i; box(shade(c, 0.8), NONE, k, k + 0.95, h, h + 2.5 + rnd() * 0.9); }
      x += w;
    }
  };
  const block = (a0, a1, top, c) => { const x0 = along(a0), x1 = along(a1), y = up(top); mid = (x0 + x1) / 2; box(c, TALL, x0, x1, 0, y); box(shade(c, 0.9), NONE, x0 + (x1 - x0) * 0.2, x0 + (x1 - x0) * 0.72, y, y + 1.4); };

  // The business quarter, palest of all and by itself. (The picture has a second one on the left; but there is a headland there on most beaches, and glass before a cliff is a pane in the air.)
  row = 0; air = 0.76;
  block(31.2, 34.8, 10.4, GLASS);
  block(34.7, 41.2, 11.6, OFFICE); block(28.8, 32.0, 7.2, OFFICE); block(43.6, 47.2, 6.2, OFFICE);

  // The hill: one street above the other, and on the top of it the dome.
  const hill = (x) => Math.max(0, 1 - ((x + 66) / 56) ** 2);
  for (let k = 4; k > 0; k--) {
    row = 5 - k; air = 0.53 + 0.04 * k;
    if (k === 4) {
      mid = along(-25.5);
      const y = up(8.6);
      box([0.74, 0.50, 0.43], HOUSE, mid - 4.2, mid + 4.2, 0, y); box(WHITE, NONE, mid - 4.6, mid + 4.6, y, y + 0.5);
      box(WHITE, NONE, mid - 2.3, mid + 2.3, y + 0.5, y + 2.2); dome(GOLD, mid, y + 2.2, 2.35, 2.6); box(WHITE, NONE, mid - 0.45, mid + 0.45, y + 4.6, y + 5.5); tri(GOLD, NONE, mid - 0.4, y + 5.5, mid + 0.4, y + 5.5, mid, up(10.9));
    }
    houses(-124 + k * 5, -11 - k * 4, (x) => 14.5 + hill(x) * 1.75 * k, 6.5);
  }

  // The clock tower, and the street it stands in.
  row = 5; air = 0.52; mid = along(21.2);
  { const y = up(8.1); box([0.84, 0.82, 0.78], HOUSE, mid - 2.9, mid + 2.9, 0, y); box(WHITE, NONE, mid - 3.2, mid + 3.2, y, y + 0.5); tri(SLATE, NONE, mid - 3, y + 0.5, mid + 3, y + 0.5, mid, up(10.9)); dome([0.34, 0.35, 0.37], mid, y - 2.9, 1.5, 1.5, 12); dome([0.34, 0.35, 0.37], mid, y - 2.9, 1.5, -1.5, 12); dome(WHITE, mid, y - 2.9, 1.2, 1.2, 12); dome(WHITE, mid, y - 2.9, 1.2, -1.2, 12); }
  row = 6; air = 0.52; houses(-HALF, HALF, (x) => 14.2 + 1.6 * Math.sin(x / 23), 8.5);

  // The white steeple, in the gap at the end of the road. There is sky behind it, and white before sky is gray.
  row = 7; air = 0.44; mid = along(1.1);
  { const y = up(4.2); box(CHALK, NONE, mid - 1.9, mid + 1.9, 0, y); box(CHALK, NONE, mid - 1.35, mid + 1.35, y, y + 2.9); tri(CHALK, NONE, mid - 1.2, y + 2.9, mid + 1.2, y + 2.9, mid, up(7.4)); }
  // The houses along the sea front, lower before the steeple so that it stands free.
  row = 8; air = 0.44; houses(-HALF, HALF, (x) => (Math.abs(x - mid) < 7 ? 7.6 : 12.6 + 1.3 * Math.sin(x / 15 + 2)), 7.5);

  // And before them trees, which go on along the coast when there are no more houses.
  row = 9; air = 0.38;
  for (let x = -HALF - 14; x < HALF + 14; x += 3.1 + rnd() * 3.4) {
    mid = x; const c = shade(TREE, 0.85 + rnd() * 0.35), r = 2.3 + rnd() * 1.9, h = 3.4 + rnd() * 2.9 + 1.6 * Math.sin(x / 31);
    box(c, NONE, x - r - 1.2, x + r + 1.2, 0, 2.1); dome(c, x, 1.9, r, h, 8); dome(c, x + r * 0.55, 1.9, r * 0.8, h * 0.72, 7);
  }
  return { at, tint, more };
}
