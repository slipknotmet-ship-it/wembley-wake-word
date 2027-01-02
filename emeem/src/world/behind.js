/**
 * EMEEM - what stands behind what.
 *
 * In a street of five storeys most of the town is behind the first row of houses,
 * and a picture of it cost as much as if it were made of glass: every window of every
 * street behind was worked out and then painted over. So whoever fills the lists asks
 * here first: can this be seen past the houses at all?
 *
 * The camera never turns away from -Z, so what it sees can be cut into upright slices.
 * For every slice this keeps how far off the walls in it are and how high they reach in the
 * picture, as a staircase: a farther wall is only worth keeping if it looks over the nearer
 * one. Something is hidden when in each of its slices a nearer wall reaches as high.
 *
 * The lists are made anew every two and a half metres, and in between the camera moves. So
 * the question is asked from seven places round it, and from as high as a jump
 * takes it. (Higher is the harder case: whoever looks over a wall from up there
 * sees less far down behind it from below.)
 */
const SLICES = 176, STEPS = 4;
/** To the side and forwards, from where the camera is now. */
const EYES = [[0, 0], [0, 2.6], [0, -3.2], [-2.8, -0.6], [2.8, -0.6], [-1.4, -2.2], [1.4, -2.2]];
/** Walls nearer than this hide nothing: a house between the camera and the hand opens up (engine/see.js). */
const OPENS = 9;
const JUMP = 3.6, LOOSE = 1;

export function createBehind() {
  const far = new Float32Array(EYES.length * SLICES * STEPS), high = new Float32Array(far.length), count = new Uint8Array(EYES.length * SLICES);
  let cx = 0, cy = 0, cz = 0, wide = 1, walls = 0;
  let first = 0, last = 0;                    // the slices of what is being looked at

  /** Before the first wall. (x, y, z) is the camera, `tan` how far it sees to either side. */
  function begin(x, y, z, tan) {
    cx = x; cy = Math.max(y, 2.9) + JUMP; cz = z; wide = tan * 1.25 + 0.15; walls = 0;
    count.fill(0);
  }

  /** Which slices a box covers, seen from (ex, ez): every one it touches, or only those whose middle it covers. */
  function slices(ex, x, hx, t0, t1, all) {
    const a = x - hx - ex, b = x + hx - ex, k = SLICES / (2 * wide);
    const lo = (Math.min(a / t0, a / t1) + wide) * k, hi = (Math.max(b / t0, b / t1) + wide) * k;
    first = Math.max(0, all ? Math.floor(lo) : Math.ceil(lo - 0.5)); last = Math.min(SLICES - 1, all ? Math.floor(hi) : Math.floor(hi - 0.5));
  }

  /** Something solid from the ground up: the middle, half the width, half the depth, and the height of its walls. */
  function wall(x, z, hx, hz, h) {
    if (h < cy + 1) return;
    walls++;
    for (let e = 0; e < EYES.length; e++) {
      const ex = cx + EYES[e][0], ez = cz + EYES[e][1], t0 = ez - z - hz, t1 = ez - z + hz;
      if (t1 <= OPENS) continue;
      slices(ex, x, hx, Math.max(t0, 1), t1, false);
      for (let i = first; i <= last; i++) {
        const s = ((i + 0.5) / SLICES * 2 - 1) * wide;
        // Where the line of sight through the middle of the slice goes in, and where it comes out.
        const p = s > 1e-5 ? (x - hx - ex) / s : s < -1e-5 ? (x + hx - ex) / s : 0, q = s > 1e-5 ? (x + hx - ex) / s : s < -1e-5 ? (x - hx - ex) / s : 1e9;
        const t = Math.max(t0, p);
        if (t < OPENS || t >= Math.min(t1, q)) continue;
        put(e * SLICES + i, t, (h - cy) / t);
      }
    }
  }
  function put(c, t, y) {
    const o = c * STEPS;
    let n = count[c], i = 0;
    while (i < n && far[o + i] <= t) { if (high[o + i] >= y) return; i++; }        // no higher than what stands before it
    let j = i; while (j < n && high[o + j] <= y) j++;                                // and what stands behind it and no higher can go
    const gone = j - i;
    if (gone === 0) {
      if (i >= STEPS) return;
      for (let k = Math.min(n, STEPS - 1); k > i; k--) { far[o + k] = far[o + k - 1]; high[o + k] = high[o + k - 1]; }
      count[c] = Math.min(STEPS, n + 1);
    } else if (gone > 1) {
      for (let k = j; k < n; k++) { far[o + k - gone + 1] = far[o + k]; high[o + k - gone + 1] = high[o + k]; }
      count[c] = n - gone + 1;
    }
    far[o + i] = t; high[o + i] = y;
  }

  /** Is all of a box that reaches up to `top` behind walls, from wherever the camera may be until the next time? */
  function hides(x, z, hx, hz, top) {
    if (!walls) return false;
    hx += LOOSE; hz += LOOSE;
    for (let e = 0; e < EYES.length; e++) {
      const ex = cx + EYES[e][0], ez = cz + EYES[e][1], t0 = ez - z - hz, t1 = ez - z + hz;
      if (t0 < OPENS) return false;
      slices(ex, x, hx, t0, t1, true);
      for (let i = first; i <= last; i++) {
        const s = ((i + 0.5) / SLICES * 2 - 1) * wide, p = s > 1e-5 ? (x - hx - ex) / s : s < -1e-5 ? (x + hx - ex) / s : 0;
        // (At its edge the middle of a slice may miss it: then its near side will do.)
        const t = p > t1 ? t0 : Math.max(t0, p), y = (top - cy) / t, c = e * SLICES + i, o = c * STEPS;
        let n = count[c], hid = false;
        for (let k = 0; k < n && far[o + k] < t; k++) if (high[o + k] >= y) { hid = true; break; }
        if (!hid) return false;
      }
    }
    return true;
  }

  return { begin, wall, hides, get walls() { return walls; } };
}
