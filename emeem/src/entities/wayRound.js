/**
 * entities/wayRound.js - THE WAY ROUND A ROW OF HOUSES.
 *
 * The Protector looks a few metres ahead and turns toward you. Round a rock, a crate or a house by
 * itself that is all it takes. Along a row of houses twenty-four metres long it is not: you stand still
 * on one side and he runs up and down the other. So when he has come no nearer for two seconds, and a
 * wall stands in between, he makes for the corner that has the shortest way round behind it.
 *
 * The corners of everything that touches what is between you are the places to go by. From each of them
 * that sees you the way is as long as it looks; from the others it is as long as to the best one they
 * can see, and on from there. He takes the best of those he can see himself.
 *
 * It is asked at most once in two seconds and only when he is stuck. Only houses count, what leans against
 * them and what stands in between: round a crate by itself he finds his way. That keeps it under a
 * millisecond, and the picture never waits for it.
 */

const MOST = 160, BESIDE = 3.5;
const px = new Float32Array(MOST), pz = new Float32Array(MOST), way = new Float32Array(MOST), done = new Uint8Array(MOST);

/** Does the straight line from a to b go through this box, made larger by k? */
function crosses(c, ax, az, bx, bz, k) {
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1;
  if (Math.abs(dx) < 1e-6) { if (ax < c.min.x - k || ax > c.max.x + k) return false; } else {
    const u = (c.min.x - k - ax) / dx, v = (c.max.x + k - ax) / dx;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  }
  if (Math.abs(dz) < 1e-6) { if (az < c.min.z - k || az > c.max.z + k) return false; } else {
    const u = (c.min.z - k - az) / dz, v = (c.max.z + k - az) / dz;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 < t1;
}
const open = (all, ax, az, bx, bz, k) => { for (let i = 0; i < all.length; i++) if (crosses(all[i], ax, az, bx, bz, k)) return false; return true; };

/**
 * @param {Array} all   the boxes round the two of them, as tall as he cannot step over
 * @param {{x:number,z:number}} a  he
 * @param {{x:number,z:number}} b  you
 * @param {number} r    half as broad as he is
 * @param {{x:number,z:number}} out  the corner he makes for
 * @returns {boolean} false: nothing stands in between, or there is no way
 */
export function wayRound(all, a, b, r, out) {
  const thin = r * 0.8, row = [], by = Math.max(2 * r, BESIDE);
  let big = false;
  for (const c of all) if (crosses(c, a.x, a.z, b.x, b.z, thin)) { row.push(c); big = big || !!c.home; }
  if (!big) return false;
  // Whatever stands so close to it that he does not fit in between belongs to it, and so do the lamps and
  // trees on the sidewalk before it: a way that leads through one of those is none.
  // (A crate against its wall too, but not what stands by that crate.)
  for (let i = 0; i < row.length; i++) {
    const o = row[i];
    if (!o.home && i) continue;
    for (const c of all) if (c.min.x < o.max.x + by && c.max.x > o.min.x - by && c.min.z < o.max.z + by && c.max.z > o.min.z - by && !row.includes(c)) row.push(c);
  }
  all = all.filter((c) => c.home || row.includes(c));
  let n = 0;
  const e = r + 0.35;
  for (const c of row) for (let i = 0; i < 4 && n < MOST; i++) {
    const x = i & 1 ? c.max.x + e : c.min.x - e, z = i & 2 ? c.max.z + e : c.min.z - e;
    if (row.some((o) => x > o.min.x - r && x < o.max.x + r && z > o.min.z - r && z < o.max.z + r)) continue;
    let twice = false;
    for (let j = 0; j < n && !twice; j++) twice = Math.abs(px[j] - x) + Math.abs(pz[j] - z) < 0.6;
    if (twice) continue;
    px[n] = x; pz[n] = z; done[n] = 0;
    way[n++] = open(all, x, z, b.x, b.z, 0.1) ? Math.hypot(x - b.x, z - b.z) : 1e9;
  }
  // The nearest to you first, and from there outward, until nothing further out can be shorter.
  let least = 1e9;
  for (;;) {
    let i = -1;
    for (let j = 0; j < n; j++) if (!done[j] && way[j] < least && (i < 0 || way[j] < way[i])) i = j;
    if (i < 0) break;
    done[i] = 1;
    const d = Math.hypot(px[i] - a.x, pz[i] - a.z);
    if (d > 0.8 && way[i] + d < least && open(all, a.x, a.z, px[i], pz[i], thin)) { least = way[i] + d; out.x = px[i]; out.z = pz[i]; }
    for (let j = 0; j < n; j++) {
      if (done[j]) continue;
      const q = way[i] + Math.hypot(px[i] - px[j], pz[i] - pz[j]);
      if (q < way[j] && q < least && open(all, px[i], pz[i], px[j], pz[j], thin)) way[j] = q;
    }
  }
  return least < 1e9;
}
