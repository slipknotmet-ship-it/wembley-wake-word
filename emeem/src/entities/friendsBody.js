import { LAYER, rng } from './friendsSkin.js';

/**
 * entities/friendsBody.js  -  the grown-up and the kid, as surfaces, and the
 * tools they are made with. The third of them is in friendsRedhead.js.
 *
 * People in the manner of an animated film: heads a size too big, simple
 * warm faces, clothes cut from a few clear shapes. They are characters, not
 * portraits, and nothing in here was measured off anybody.
 *
 * EVERY PART IS A FUNCTION, sampled. Each piece is a patch p(u, v), and its
 * normals come from the function itself rather than from the triangles. That is
 * what lets a nose, a cheek and a lapel shade smoothly on a mesh this thin: the
 * silhouette is coarse and the light is not.
 *
 * The kid is NOT the grown-up at two thirds. He has his own numbers: a rounder
 * skull with the eyes set lower in it, bigger irises, a button nose, a short
 * neck, narrow shoulders, and hands and feet he has not grown into yet.
 *
 * Metres, feet on y = 0, FACING +Z, so the left hand is at +x. Arms are modelled held
 * off the body, so that the armpit is real; the rig lowers them.
 *
 * This file knows no three.js. It returns plain typed arrays.
 */

// ------------------------------------------------------------------- numbers
/** The arms' bind angle off vertical. */
export const ARM_BIND = 0.62;
const AX = Math.sin(ARM_BIND), AY = -Math.cos(ARM_BIND);

export const srgb = (hex) => [16, 8, 0].map((s) => {
  const c = ((hex >> s) & 255) / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});

/** The first two of them in colour. The belt is one word to change. */
export const COLOUR = {
  // Mixed a shade darker and greyer than they should look: the sun in this game
  // is strong, and the film curve it goes through adds colour of its own.
  skin: srgb(0xd89c7d), blush: srgb(0xc8604c), kidSkin: srgb(0xdfaa88),
  cap: srgb(0x5d1a26), capUnder: srgb(0x35101a),
  jacket: srgb(0x3b444f), lining: srgb(0x14171d), zip: srgb(0xfa6208),
  shirt: srgb(0x5c5d43), trousers: srgb(0x644a39),
  trainer: srgb(0x1c2538), rubber: srgb(0xe4e1da),
  darkHair: srgb(0x2b1f19), beard: srgb(0x2f221b), kidHair: srgb(0x6b4b34),
  black: srgb(0x1b1b1e), blackKnit: srgb(0x1f1f23), blackShoe: srgb(0x161618),
  belt: srgb(0xc4161c),
  white: srgb(0xf7f4ee), pupil: srgb(0x0b0807), iris: srgb(0x6b3f1e), irisRim: srgb(0x2c180c),
  mouth: srgb(0x591c1c), lip: srgb(0xc27059), teeth: srgb(0xfbf6ec), lash: srgb(0x24150f),
};

export const GROWNUP = {
  name: 'grownup',
  // Joints.
  hip: [0.094, 0.930, 0.000], knee: 0.505, ankle: 0.098,
  spine: 1.060, chest: 1.235, neck: 1.490, skull: 1.560,
  shoulder: [0.186, 1.388, -0.012], upperArm: 0.286, foreArm: 0.250,
  // The foot: heel behind the ankle, ball in front of it, tip of the toe.
  heel: 0.075, ball: 0.125, toe: 0.215, footW: 0.049,
  eye: [0.0385, 1.700, 0.0690], eyeR: 0.0238,
  // Heads a size too big, both of them. It is how a film makes a face readable
  // from across a wood, and his has a cap and a beard to be read through.
  headScale: 1.12, height: 1.92, hand: 1,
};

export const KID = {
  name: 'kid',
  hip: [0.066, 0.612, 0.000], knee: 0.336, ankle: 0.066,
  spine: 0.700, chest: 0.808, neck: 0.976, skull: 1.022,
  shoulder: [0.112, 0.894, -0.006], upperArm: 0.178, foreArm: 0.166,
  heel: 0.050, ball: 0.082, toe: 0.146, footW: 0.036,
  eye: [0.0400, 1.103, 0.0620], eyeR: 0.0248,
  headScale: 1.08, height: 1.30, hand: 0.64,
};

/** Bones, parents first. Left before right, always: see `mirror`. */
export const BONES = [
  'pelvis', 'spine', 'chest', 'neck', 'head', 'jaw', 'lids', 'brows',
  'eyeL', 'eyeR', 'clavL', 'clavR', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR',
  'fingL', 'fingR', 'tipL', 'tipR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR',
  'toeL', 'toeR', 'swingL', 'swingR', 'swing',
];
export const PARENT = {
  pelvis: null, spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', jaw: 'head', lids: 'head', brows: 'head',
  eyeL: 'head', eyeR: 'head', clavL: 'chest', clavR: 'chest', armL: 'clavL', armR: 'clavR', foreL: 'armL', foreR: 'armR',
  handL: 'foreL', handR: 'foreR', fingL: 'handL', fingR: 'handR', tipL: 'fingL', tipR: 'fingR',
  thighL: 'pelvis', thighR: 'pelvis', shinL: 'thighL', shinR: 'thighR', footL: 'shinL', footR: 'shinR',
  toeL: 'footL', toeR: 'footR', swingL: null, swingR: null, swing: null,
};
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
/** The same bone on the other side of him. */
const OTHER = BONES.map((n, i) => (n.endsWith('L') ? i + 1 : i));
/** What swings: the jacket's open fronts on him, the belt's ends on the boy, long
 *  hair on the third - which hangs from the neck, or it would turn with the head
 *  like a board. `swing`, the one in the middle, is only the fall of hair behind. */
export const SWING_PARENT = { grownup: 'chest', kid: 'pelvis', redhead: 'chest' };

/** Where each bone turns, in the bind pose. */
export function jointsOf(K) {
  const [sx, sy, sz] = K.shoulder;
  const adult = K.name !== 'kid';
  const arm = (d, n) => [sx + AX * d + -AY * n, sy + AY * d + AX * n, sz];
  const J = {
    pelvis: [0, K.hip[1], 0], spine: [0, K.spine, -0.004], chest: [0, K.chest, -0.008],
    neck: [0, K.neck, -0.014], head: [0, K.skull, -0.006],
    jaw: [0, K.eye[1] - 0.030, 0.008], lids: [0, K.eye[1], K.eye[2]], brows: [0, K.eye[1] + 0.03, K.eye[2]],
    eyeL: K.eye.slice(), clavL: [0.03, sy + 0.02, -0.01], armL: K.shoulder.slice(),
    foreL: arm(K.upperArm, 0), handL: arm(K.upperArm + K.foreArm, 0),
    fingL: arm(K.upperArm + K.foreArm + 0.088 * K.hand, 0),
    tipL: arm(K.upperArm + K.foreArm + 0.124 * K.hand, 0),
    thighL: K.hip.slice(), shinL: [K.hip[0], K.knee, 0.004], footL: [K.hip[0], K.ankle, 0],
    toeL: [K.hip[0], 0.018, K.ball],
    swingL: K.swing || (adult ? [0.125, 1.300, 0.105] : [0.010, 0.704, 0.098]),
    swing: [0, K.neck + 0.05, -0.060],
  };
  for (const n of BONES) if (n.endsWith('R')) { const l = J[n.slice(0, -1) + 'L']; J[n] = [-l[0], l[1], l[2]]; }
  return J;
}

// ------------------------------------------------------------------- helpers
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v) => clamp(v, 0, 1);
export const mix = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const gauss = (d, s) => Math.exp(-(d * d) / (s * s));
export const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const scale3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
/** n + 1 evenly spaced samples. */
export const steps = (n, a = 0, b = 1) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

/**
 * Smooth curve through [t, a, b, c...] rows. Writes into `out`. A ring of the
 * body asks for the same t at every point round it, and for one a hair further
 * on to find which way the surface faces, so the last two answers are kept.
 */
export function curve(rows) {
  const n = rows.length, c = rows[0].length - 1;
  const kept = [[], []], keptT = [NaN, NaN];
  let next = 0;
  return (t, out) => {
    for (let w = 0; w < 2; w++) if (keptT[w] === t) { for (let k = 0; k < c; k++) out[k] = kept[w][k]; return out; }
    let i = 0;
    while (i < n - 2 && t > rows[i + 1][0]) i++;
    const k1 = rows[i], k2 = rows[i + 1], k0 = rows[i > 0 ? i - 1 : 0], k3 = rows[i + 2 < n ? i + 2 : n - 1];
    const span = k2[0] - k1[0];
    const f = clamp01((t - k1[0]) / span), f2 = f * f, f3 = f2 * f;
    const s1 = k2[0] > k0[0] ? span / (k2[0] - k0[0]) : 0, s2 = k3[0] > k1[0] ? span / (k3[0] - k1[0]) : 0;
    for (let k = 1; k <= c; k++) {
      out[k - 1] = (2 * f3 - 3 * f2 + 1) * k1[k] + (f3 - 2 * f2 + f) * (k2[k] - k0[k]) * s1
        + (3 * f2 - 2 * f3) * k2[k] + (f3 - f2) * (k3[k] - k1[k]) * s2;
      kept[next][k - 1] = out[k - 1];
    }
    keptT[next] = t; next ^= 1;
    return out;
  };
}

/** Radius of a rounded box in direction (s, c): a across, b front or back. */
export function box(s, c, a, b, p) {
  return Math.pow(Math.pow(Math.abs(s) / a, p) + Math.pow(Math.abs(c) / b, p), -1 / p);
}

// ------------------------------------------------------------------- builder
/** Room for the largest of them, so that nothing has to grow while it fills:
 *  half the time this once took went on clearing up after itself. */
const ROOM = 5600;

export function createBuilder() {
  const pos = new Float32Array(ROOM * 3), nor = new Float32Array(ROOM * 3), col = new Float32Array(ROOM * 3);
  const uv = new Float32Array(ROOM * 2), surf = new Float32Array(ROOM * 4), lit = new Float32Array(ROOM * 4);
  const bi = new Uint8Array(ROOM * 4), bw = new Float32Array(ROOM * 4);
  const idx = [], mid = [], shade = [];
  const mu = new Float32Array(64), mv = new Float32Array(64);
  let count = 0;
  const _a = [0, 0, 0], _b = [0, 0, 0], _c = [0, 0, 0], _p = [0, 0, 0], _n = [0, 0, 0];
  const W = [];                                 // [bone, weight, ...] for one vertex

  /** Two short steps along the surface from `at`. One-sided, because every point
   *  asked for here is asked for ten thousand times while somebody waits. */
  function normalAt(fn, u, v, at, hi, wrap, out) {
    const e = wrap || u + 1e-3 <= hi[0] ? 1e-3 : -1e-3, g = v + 1e-3 <= hi[1] ? 1e-3 : -1e-3;
    const k = e * g < 0 ? -1 : 1;
    fn(u + e, v, _a); fn(u, v + g, _b);
    const ux = (_a[0] - at[0]) * k, uy = (_a[1] - at[1]) * k, uz = (_a[2] - at[2]) * k;
    const vx = _b[0] - at[0], vy = _b[1] - at[1], vz = _b[2] - at[2];
    out[0] = uy * vz - uz * vy; out[1] = uz * vx - ux * vz; out[2] = ux * vy - uy * vx;
    return Math.hypot(out[0], out[1], out[2]);
  }

  /**
   * One patch.
   * @param {object} o
   *   us, vs   sample positions, so detail can be bought where it is needed
   *   fn       (u, v, out) => void
   *   wrap     u is a closed loop: us covers one period, first = last
   *   flip     turn the surface inside out
   *   color    [r,g,b] or (u, v, p, n) => [r,g,b]
   *   surf     [layer, roughness, relief, crease] or a function giving one
   *   lit      0..1 of the sky it sees, multiplied into the general occlusion
   *   glow     how much it shines by itself, in units of the light around it
   *   flesh    1 for skin: light goes a little way in and comes out red
   *   thin     1 where the light comes right through, which is only in an ear
   *   front    metres nearer the lens it counts as being, and only for what hides
   *            what: a mouth is painted ON a face, however far the jaw has dropped
   *   bones    bone name, or (w, u, v, p) pushing name, weight pairs
   *   swapUV   turn the relief a quarter turn
   *   fit      metres in one repeat of the pattern, for a pattern that must meet itself
   *   mirror   build the other side too, on the right-hand bones
   *   shade    0 no shadow, 1 a coarse one, 2 every triangle
   *   far      [rows, columns] to stride over in the version seen from a distance,
   *            or 0 for something too small to be seen from there at all
   */
  function patch(o) {
    const nu = o.us.length, nv = o.vs.length;
    const lo1 = o.vs[0], hi = [o.us[nu - 1], o.vs[nv - 1]];
    const base = count, size = nu * nv;
    let at = base;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++, at++) {
      const u = o.us[i], v = o.vs[j];
      o.fn(u, v, _p);
      let len = normalAt(o.fn, u, v, _p, hi, o.wrap, _n);
      // At the tip of a cap the ring has shrunk to a point and has no direction
      // of its own; look a little way in from it instead.
      for (let k = 0.004; len < 1e-9 && k < 0.2; k *= 2) {
        const vv = v + (hi[1] - lo1) * (v > (lo1 + hi[1]) / 2 ? -k : k);
        o.fn(u, vv, _c);
        len = normalAt(o.fn, u, vv, _c, hi, o.wrap, _n);
      }
      const s = (o.flip ? -1 : 1) / (len || 1);
      _n[0] *= s; _n[1] *= s; _n[2] *= s;
      const c = typeof o.color === 'function' ? o.color(u, v, _p, _n) : o.color;
      const f = typeof o.surf === 'function' ? o.surf(u, v, _p) : o.surf;
      for (let k = 0; k < 3; k++) { pos[at * 3 + k] = _p[k]; nor[at * 3 + k] = _n[k]; col[at * 3 + k] = c[k]; }
      for (let k = 0; k < 4; k++) surf[at * 4 + k] = f[k];
      // In what is left over of the number of the layer: see friendsSkin.js.
      if (o.front) surf[at * 4] += o.front * 10;
      lit[at * 4] = typeof o.lit === 'function' ? o.lit(u, v, _p, _n) : (o.lit === undefined ? 1 : o.lit);
      lit[at * 4 + 1] = o.glow || 0; lit[at * 4 + 2] = o.flesh || 0; lit[at * 4 + 3] = o.thin ? o.thin(u, v) : 0;
      W.length = 0;
      if (typeof o.bones === 'string') W.push(o.bones, 1); else o.bones(W, u, v, _p);
      let total = 0;
      for (let k = 1; k < W.length; k += 2) total += Math.max(0, W[k]);
      for (let k = 0; k < W.length; k += 2) { bi[at * 4 + k / 2] = B[W[k]]; bw[at * 4 + k / 2] = Math.max(0, W[k + 1]) / total; }
    }
    // Metres along the surface, so a diamond of quilting is the same size on a
    // cuff as it is across the back.
    const jm = nv >> 1, im = nu >> 1;
    for (let i = 1; i < nu; i++) mu[i] = mu[i - 1] + apart(base + jm * nu + i, base + jm * nu + i - 1);
    // Stretched so that a whole number of repeats goes round: no seam up the back.
    if (o.fit) { const k = (Math.max(1, Math.round(mu[nu - 1] / o.fit)) * o.fit) / mu[nu - 1]; for (let i = 1; i < nu; i++) mu[i] *= k; }
    for (let j = 1; j < nv; j++) mv[j] = mv[j - 1] + apart(base + j * nu + im, base + (j - 1) * nu + im);
    // Counting from the middle keeps a pattern symmetrical about the spine.
    at = base;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++, at++) {
      const across = mu[i] - mu[im], along = (o.v0 || 0) + mv[j];
      uv[at * 2] = o.swapUV ? along : across; uv[at * 2 + 1] = o.swapUV ? across : along;
    }
    count += size;
    weave(o, base, nu, nv, false);
    if (!o.mirror) return;
    for (let a = base, b = count; a < base + size; a++, b++) {
      for (let k = 0; k < 3; k++) { const m = k ? 1 : -1; pos[b * 3 + k] = pos[a * 3 + k] * m; nor[b * 3 + k] = nor[a * 3 + k] * m; col[b * 3 + k] = col[a * 3 + k]; }
      for (let k = 0; k < 4; k++) { surf[b * 4 + k] = surf[a * 4 + k]; lit[b * 4 + k] = lit[a * 4 + k]; bw[b * 4 + k] = bw[a * 4 + k]; bi[b * 4 + k] = OTHER[bi[a * 4 + k]]; }
      uv[b * 2] = uv[a * 2]; uv[b * 2 + 1] = uv[a * 2 + 1];
    }
    count += size;
    weave(o, base + size, nu, nv, true);
  }

  const apart = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);

  /** The triangles between them. */
  function weave(o, base, nu, nv, mirrored) {
    const solid = !!o.flip === mirrored;       // two wrongs make a right
    const quads = (out, sj, si) => {
      for (let j = 0; j < nv - 1; j += sj) for (let i = 0; i < nu - 1; i += si) {
        const j1 = Math.min(nv - 1, j + sj), i1 = Math.min(nu - 1, i + si);
        const a = base + j * nu + i, b = base + j * nu + i1, c = base + j1 * nu + i1, d = base + j1 * nu + i;
        const tri = (x, y, z) => { if (area(x, y, z)) { if (solid) out.push(x, y, z); else out.push(x, z, y); } };
        tri(a, b, c); tri(a, c, d);
      }
    };
    quads(idx, 1, 1);
    if (o.far) quads(mid, o.far[0], o.far[1]); else if (o.far !== 0) quads(mid, nv > 4 ? 2 : 1, nu > 7 ? 2 : 1);
    if (o.shade) quads(shade, o.shade === 1 ? Math.max(2, Math.round(nv / 5)) : 1, o.shade === 1 ? Math.max(2, Math.round(nu / 7)) : 1);
  }
  /** A cap's last ring is a point; the triangles that vanish into it are dropped. */
  function area(a, b, c) {
    const x = (i, k) => pos[i * 3 + k];
    const e = 1e-7;
    const same = (i, j) => Math.abs(x(i, 0) - x(j, 0)) < e && Math.abs(x(i, 1) - x(j, 1)) < e && Math.abs(x(i, 2) - x(j, 2)) < e;
    return !(same(a, b) || same(b, c) || same(a, c));
  }

  /**
   * How much sky each point can see past the rest of the body, from a handful
   * of balls. Under the chin, between the legs and up the jacket all go dark
   * without anybody painting them.
   */
  function occlude(balls) {
    for (let i = 0; i < count; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
      let open = 1;
      for (let k = 0; k < balls.length; k++) {
        const b = balls[k];
        const dx = b[0] - x, dy = b[1] - y, dz = b[2] - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const r2 = b[3] * b[3];
        if (d2 > r2 * 30) continue;
        const d = Math.sqrt(d2);
        const c = (nx * dx + ny * dy + nz * dz) / (d + 1e-6);
        if (c <= 0) continue;
        open *= 1 - 0.75 * c * Math.min(1, r2 / d2);
      }
      open *= 0.80 + 0.20 * ss(0.0, 0.16, y);     // the ground takes a little of it too
      lit[i * 4] *= Math.max(0.16, open);
    }
  }

  function finish() {
    const all = new Uint16Array(idx.length + mid.length + shade.length);
    all.set(idx); all.set(mid, idx.length); all.set(shade, idx.length + mid.length);
    return {
      position: pos.slice(0, count * 3), normal: nor.slice(0, count * 3), color: col.slice(0, count * 3), uv: uv.slice(0, count * 2),
      surf: surf.slice(0, count * 4), lit: lit.slice(0, count * 4),
      skinIndex: bi.slice(0, count * 4), skinWeight: bw.slice(0, count * 4),
      index: all, count: idx.length, midCount: mid.length, shadeCount: shade.length,
    };
  }
  return { patch, occlude, finish };
}

// --------------------------------------------------------------------- skull
/**
 * A head: rings up the skull, with the face pushed out of the front of it.
 *
 * `rows` is y from eye level, half width, front, back, and how far the ring
 * sits forward. `face` adds height toward the viewer at a point on the face, so
 * a feature is written where it is seen: x across, y up from the eyes.
 */
export function makeSkull(K, rows, face) {
  const at = curve(rows);
  const r = [0, 0, 0, 0];
  const y0 = rows[0][0], y1 = rows[rows.length - 1][0];
  const ey = K.eye[1];
  function point(th, y, out) {
    const s = Math.sin(th), c = Math.cos(th);
    at(clamp(y, y0, y1), r);
    const R = box(s, c, r[0], c > 0 ? r[1] : r[2], 2.25);
    out[0] = R * s; out[1] = ey + y; out[2] = R * c + r[3];
    if (c > 0) out[2] += face(out[0], y) * ss(0, 0.40, c);
    return out;
  }
  const _q = [0, 0, 0], _e = [0, 0, 0], _f = [0, 0, 0];
  /** The same surface, lifted off by h along its own outward direction. */
  function shell(th, y, h, out) {
    const g = y + 1e-3 > y1 ? -1e-3 : 1e-3, k = Math.sign(g);
    point(th, y, _q);
    point(th + 1e-3, y, _e); point(th, y + g, _f);
    const ax = (_e[0] - _q[0]) * k, ay = (_e[1] - _q[1]) * k, az = (_e[2] - _q[2]) * k;
    const bx = _f[0] - _q[0], by = _f[1] - _q[1], bz = _f[2] - _q[2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    out[0] = _q[0] + (nx / l) * h; out[1] = _q[1] + (ny / l) * h; out[2] = _q[2] + (nz / l) * h;
    return out;
  }
  /** Depth of the face at (x, y), for laying a mouth or an eyebrow on it. */
  function faceZ(x, y) {
    let a = 0, xa = 0, m = x * 11;                // a head is about nine centimetres to the ear
    for (let i = 0; i < 8; i++) {
      point(m, y, _q);
      if (Math.abs(_q[0] - x) < 1e-6 || _q[0] === xa) break;
      const t = m + ((x - _q[0]) * (m - a)) / (_q[0] - xa);
      a = m; xa = _q[0]; m = clamp(t, -1.5, 1.5);
    }
    return _q[2];
  }
  return { point, shell, faceZ, y0, y1 };
}

/** Longitudes round a head: tight across the face, loose round the back. */
export const headUs = (n) => steps(n, -1, 1).map((t) => Math.PI * (0.36 * t + 0.64 * t * t * t));

/** The parts of a face all of them have. */
export function addFace(b, K, H, F) {
  const [ex, ey, ez] = K.eye;
  const r = K.eyeR;
  const plain = (rough, d = 0) => [LAYER.SKIN, rough, d, 0];

  // --- eyeballs: rings round the line of sight, so that the edge of the iris
  // is an edge and not a blur. Each ring is doubled where the colour changes.
  const ringA = [0, F.pupil, F.pupil, F.iris * 0.86, F.iris * 0.86, F.iris, F.iris, 0.95, 1.5];
  const iris = F.irisColour || COLOUR.iris, rim = F.irisRim || COLOUR.irisRim;
  const ringC = [COLOUR.pupil, COLOUR.pupil, scale3(iris, 0.75), scale3(iris, 1.45), rim, rim, COLOUR.white, COLOUR.white, scale3(COLOUR.white, 0.8)];
  b.patch({
    us: steps(14), vs: steps(ringA.length - 1), wrap: true, mirror: true, flip: true, bones: 'eyeL', shade: 0,
    fn: (u, v, o) => {
      const i = Math.min(ringA.length - 2, Math.floor(v * (ringA.length - 1) + 1e-9));
      const a = mix(ringA[i], ringA[i + 1], v * (ringA.length - 1) - i);
      const t = u * Math.PI * 2;
      // A very slight bulge over the iris, as there is on a real one.
      const R = r * (1 + 0.035 * (1 - ss(F.iris * 0.7, F.iris * 1.2, a)));
      o[0] = ex + Math.sin(a) * Math.cos(t) * R; o[1] = ey + Math.sin(a) * Math.sin(t) * R; o[2] = ez + Math.cos(a) * R;
    },
    color: (u, v) => {
      const i = Math.round(v * (ringA.length - 1));
      const c = ringC[i];
      // The iris catches light at the bottom, opposite the window it reflects.
      return i === 2 || i === 3 ? scale3(c, 1 - 0.45 * Math.sin(u * Math.PI * 2)) : c;
    },
    surf: plain(0.10), lit: (u, v) => (v > 0.7 ? 0.80 - 0.18 * Math.sin(u * Math.PI * 2) : 1),
  });
  // The catchlights are what make an eye look back at you, and at this size they
  // cannot be left to chance reflections. They hang on the HEAD, not the eye, so
  // they stay put like a window does while the eye turns underneath them.
  for (const [ox, oy, s] of [[-0.24, 0.27, 0.165], [0.22, -0.20, 0.085]]) {
    for (const side of [1, -1]) {
      b.patch({
        us: steps(8), vs: [0, 1], wrap: true, flip: true, bones: 'head', shade: 0, far: 0, color: [1, 1, 1], surf: plain(0.3), glow: 2.2,
        fn: (u, v, o) => {
          const t = u * Math.PI * 2;
          const x = ox + Math.cos(t) * s * v, y = oy + Math.sin(t) * s * 1.15 * v;
          const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
          o[0] = side * ex + x * r * 1.062; o[1] = ey + y * r * 1.062; o[2] = ez + z * r * 1.062;
        },
      });
    }
  }

  // --- lids. Shells round the same centre: the upper one turns to blink, and a
  // thick dark edge on it is the lash line that carries the eye at a distance.
  const lid = (lam, a, R, o) => {
    o[0] = ex + Math.sin(lam) * R; o[1] = ey + Math.cos(lam) * Math.sin(a) * R; o[2] = ez + Math.cos(lam) * Math.cos(a) * R;
  };
  // Outer corners a touch higher than the inner ones, and the lower lid pushed up
  // in the middle by the cheek: that is a smile, seen without the mouth.
  const upEdge = (l) => F.lidUp - 0.24 * l * l + 0.05 * l, loEdge = (l) => -F.lidLo + 0.20 * l * l + 0.05 * l;
  const lam = steps(9, -1.28, 1.28);
  b.patch({
    us: lam, vs: [0, 0.35, 1], mirror: true, bones: 'lids', shade: 0,
    fn: (u, v, o) => lid(u, mix(upEdge(u), 2.1, v), r * 1.095, o),
    color: (u, v) => mix3(F.skin, F.lidTint, 0.55 * (1 - v)), surf: plain(0.55, 0.5), lit: 0.92, flesh: 1,
  });
  b.patch({
    us: lam, vs: [0, 0.5, 1], mirror: true, bones: 'lids', shade: 0, color: COLOUR.lash, surf: plain(0.6),
    fn: (u, v, o) => lid(u, upEdge(u) + mix(-0.03, 0.11, v), r * (1.090 + (v > 0.3 && v < 0.7 ? F.lash : 0.0)), o),
  });
  b.patch({
    us: lam, vs: [0, 0.4, 1], mirror: true, bones: 'head', shade: 0, flip: true,
    fn: (u, v, o) => lid(u, mix(loEdge(u), -2.0, v), r * 1.090, o),
    color: (u, v) => mix3(F.skin, COLOUR.blush, 0.32 * (1 - v)), surf: plain(0.55, 0.5), lit: 0.95, flesh: 1,
  });

  // --- brows
  b.patch({
    us: steps(5), vs: steps(6), wrap: true, mirror: true, flip: true, bones: 'brows', shade: 0,
    fn: (u, v, o) => {
      const t = u * Math.PI * 2;
      // Low by the nose, highest two thirds of the way out. The other way round
      // is a worried man.
      const x = mix(F.brow.x0, F.brow.x1, v), y = F.brow.y + F.brow.arch * Math.sin(Math.PI * Math.pow(v, 1.3) * 0.90) - F.brow.drop * v * v;
      const k = Math.pow(Math.sin(Math.PI * clamp(0.12 + 0.86 * v, 0, 1)), 0.6) * (1 - 0.40 * v);
      const z = H.faceZ(x, y);
      o[0] = x; o[1] = ey + y + Math.sin(t) * F.brow.w * k; o[2] = z + 0.001 + Math.cos(t) * F.brow.w * 0.62 * k;
    },
    color: F.browColour, surf: [LAYER.HAIR, 0.7, 0.7, 0], swapUV: true,
  });

  // --- the smile: a dark opening, a row of teeth, and two lips round it. The
  // lower edge belongs to the jaw, so opening the mouth is one bone.
  const M = F.mouth;
  const up = (s) => M.y + M.lift * s * s - 0.0012 * gauss(s, 0.22);
  const dn = (s) => M.y + M.lift * s * s - M.open * (1 - s * s);
  const onFace = (s, y, h, o) => { const x = s * M.w; o[0] = x; o[1] = ey + y; o[2] = H.faceZ(x, y) + h; };
  // The corners of a mouth stay where they are when the jaw drops, and both lips
  // with them: what opens is an almond, and not a letter box with loose ends.
  const drops = (s) => 1 - Math.pow(Math.abs(s), 3);
  const jawed = (w, u, v) => { const k = v * drops(u); w.push('jaw', k, 'head', 1 - k); };
  const S9 = steps(8, -1, 1);
  b.patch({
    us: S9, vs: [0, 0.55, 1], bones: jawed, shade: 0, flip: true, front: 0.014,
    fn: (u, v, o) => onFace(u, mix(up(u), dn(u), v), 0.0014, o),
    color: (u, v) => mix3(COLOUR.mouth, COLOUR.blush, 0.55 * ss(0.4, 1, v)), surf: plain(0.35), lit: (u, v) => 0.35 + 0.5 * v,
  });
  b.patch({
    us: S9.map((s) => s * 0.90), vs: [0, 1], bones: 'head', shade: 0, flip: true, front: 0.016,
    fn: (u, v, o) => onFace(u, mix(up(u), mix(up(u), dn(u), 0.52), v), 0.0024, o),
    color: (u) => scale3(COLOUR.teeth, 1 - 0.22 * u * u), surf: plain(0.18), lit: 0.95,
  });
  const lip = (edge, w, h, bone, tint) => b.patch({
    us: steps(4), vs: S9, wrap: true, flip: true, bones: bone, shade: 0, front: 0.016,
    fn: (u, v, o) => {
      const t = u * Math.PI * 2, k = Math.sqrt(Math.max(0.02, 1 - v * v * 0.93));
      onFace(v * 1.04, edge(v) + Math.sin(t) * w * k, 0, o);
      o[2] += 0.0010 + Math.cos(t) * h * k;
    },
    color: tint, surf: plain(0.34), lit: 0.95, flesh: 1,
  });
  const rose = F.lip || COLOUR.lip;
  lip(up, M.lipU, 0.0030, 'head', mix3(F.skin, rose, 0.75));
  lip(dn, M.lipL, 0.0042, (w, u, v) => { const k = drops(v); w.push('jaw', k, 'head', 1 - k); }, rose);

  // --- ears: a flattened shell with a hollow in it
  const E = F.ear;
  b.patch({
    us: steps(9), vs: [0, 0.32, 0.62, 1], wrap: true, mirror: true, bones: 'head', shade: 0,
    fn: (u, v, o) => {
      const t = u * Math.PI * 2;
      const R = v < 0.62 ? v / 0.62 : 1;
      const lobe = 1 - 0.20 * Math.max(0, -Math.sin(t));
      const rim = v < 0.62 ? -0.0035 * (1 - ss(0.3, 0.62, v)) * E.h / 0.03 + 0.0055 * ss(0.1, 0.62, v) : mix(0.0055, -0.012, (v - 0.62) / 0.38);
      const cz = Math.cos(t) * E.w * R * lobe, cy = Math.sin(t) * E.h * R * lobe;
      o[0] = E.x + rim - cz * 0.62; o[1] = ey + E.y + cy; o[2] = E.z + cz * 0.80 - 0.10 * cy;
    },
    color: (u, v) => mix3(F.skin, COLOUR.blush, v < 0.4 ? 0.42 : 0.22), surf: plain(0.55, 0.5), lit: (u, v) => (v < 0.4 ? 0.6 : 0.95),
    // Gristle and skin, with nothing in it to stop the light: all but the root.
    flesh: 1, thin: (u, v) => 1 - ss(0.62, 1, v),
  });
}

// --------------------------------------------------------------------- limbs
/** Weights that hand over from one bone to the next round a hinge. */
export function hinge(w, a, b, t, half) { const k = ss(-half, half, t); w.push(a, 1 - k, b, k); }

/** Point on an arm: d metres down the bone, angle t round it (0 outside, +90 forward). */
export function armPoint(K, d, t, rx, rz, o, oz = 0) {
  const [sx, sy, sz] = K.shoulder;
  const n = Math.cos(t) * rx;
  o[0] = sx + AX * d - AY * n; o[1] = sy + AY * d + AX * n; o[2] = sz + Math.sin(t) * rz + oz;
}

/** A hand, open and a little cupped. `S` is its size against a grown man's. */
export function addHand(b, K, skin, S, thick) {
  const L0 = K.upperArm + K.foreArm;
  const surf = [LAYER.SKIN, 0.52, 0.6, 0];
  const warm = (k) => mix3(skin, COLOUR.blush, k);
  const palm = curve([[-0.030, 0.0215, 0.0235, 0], [0.000, 0.0195, 0.0265, 0.001], [0.030, 0.0190, 0.0370, 0.002], [0.062, 0.0178, 0.0425, 0.001], [0.088, 0.0150, 0.0410, 0], [0.100, 0.0070, 0.0340, 0]]);
  const _r = [0, 0, 0];
  b.patch({
    us: steps(8), vs: [-0.030, 0.0, 0.034, 0.066, 0.090, 0.101], wrap: true, mirror: true, shade: 0, flesh: 1,
    fn: (u, v, o) => { palm(v, _r); armPoint(K, L0 + v * S, u * Math.PI * 2, _r[0] * S * thick, _r[1] * S, o, _r[2] * S); },
    bones: (w, u, v) => hinge(w, 'foreL', 'handL', v * S, 0.016 * S),
    color: (u, v) => warm(0.10 + 0.16 * ss(0.05, 0.10, v)), surf,
  });
  // Four fingers, each its own length, fanned so that an open hand is a star.
  //              root z, length, fan, radius
  const FING = [[0.0300, 0.074, 0.115, 0.0100], [0.0100, 0.082, 0.030, 0.0104], [-0.0105, 0.076, -0.055, 0.0101], [-0.0300, 0.061, -0.165, 0.0092]];
  for (const [z0, len, fan, R] of FING) {
    b.patch({
      us: steps(5), vs: [-0.12, 0.34, 0.72, 0.94, 1], wrap: true, mirror: true, shade: 0, far: [2, 2], flesh: 1,
      fn: (u, v, o) => {
        const k = (v > 0.72 ? Math.sqrt(Math.max(0, 1 - ((v - 0.72) / 0.28) ** 2)) : 1) * (1 - 0.14 * v) * thick;
        armPoint(K, L0 + (0.088 + v * len * Math.cos(fan)) * S, u * Math.PI * 2, R * S * k, R * S * k, o, (z0 + v * len * Math.sin(fan)) * S);
        // Relaxed fingers are never flat: they lean a little into the palm.
        const cup = -0.010 * v * v * S;
        o[0] -= AY * cup; o[1] += AX * cup;
      },
      bones: (w, u, v) => { const k = ss(0.30, 0.62, v), h = ss(-0.16, 0.10, v); w.push('handL', 1 - h, 'fingL', h * (1 - k), 'tipL', h * k); },
      color: (u, v) => warm(0.14 + 0.22 * ss(0.5, 1, v)), surf, lit: 0.97,
    });
  }
  b.patch({
    us: steps(5), vs: [-0.10, 0.36, 0.76, 0.95, 1], wrap: true, mirror: true, shade: 0, far: [2, 2], flesh: 1,
    fn: (u, v, o) => {
      const k = (v > 0.76 ? Math.sqrt(Math.max(0, 1 - ((v - 0.76) / 0.24) ** 2)) : 1) * (1.12 - 0.20 * v) * thick;
      const d = 0.018 + v * 0.050, z = 0.026 + v * 0.045 - 0.012 * v * v;
      armPoint(K, L0 + d * S, u * Math.PI * 2, 0.0112 * S * k, 0.0125 * S * k, o, z * S);
      const cup = -0.010 * v * S;
      o[0] -= AY * cup; o[1] += AX * cup;
    },
    bones: 'handL', color: (u, v) => warm(0.14 + 0.2 * ss(0.5, 1, v)), surf,
  });
}

/** A shoe on a white or black sole, with a toe that can bend. */
export function addShoe(b, K, o) {
  const { heel, toe, ball } = K, x0 = K.hip[0], W = K.footW, len = toe + heel;
  const outline = (t, grow, out) => {
    // Plan view: round at the heel, widest across the ball, turned in at the toe.
    const c = Math.cos(t), s = Math.sin(t);
    // Squarer than an ellipse, or every shoe comes to a point.
    const p = Math.pow(Math.pow(Math.abs(c), 2.7) + Math.pow(Math.abs(s), 2.7), -1 / 2.7);
    const z = c * p * ((c > 0 ? toe : heel) + grow);
    const f = clamp01((z + heel) / len);
    out[0] = x0 + s * p * (W * (0.80 + 0.26 * Math.sin(Math.PI * clamp01(1.25 * f - 0.30))) + grow) + 0.003 - 0.007 * ss(0.5, 1, f); out[2] = z;
  };
  const bones = (w, u, v, p) => hinge(w, 'footL', 'toeL', p[2] - ball, 0.03);
  // The curl of the toe off the ground, there on every shoe ever made.
  const spring = (z) => 0.010 * (len / 0.29) * Math.pow(clamp01((z - ball) / (toe - ball)), 2);
  b.patch({
    us: steps(12), vs: [0, 0.18, 0.82, 1], wrap: true, mirror: true, shade: 0, far: [3, 2], bones,
    fn: (u, v, p) => {
      const t = u * Math.PI * 2;
      // Up the side with a softened edge at the bottom and the top.
      outline(t, 0.003 - 0.007 * (1 - ss(0, 0.18, v)) - 0.007 * ss(0.82, 1, v) + 0.0012 * Math.sin(Math.PI * v), p);
      p[1] = o.sole * v + spring(p[2]);
    },
    color: o.soleColour, surf: [LAYER.SKIN, 0.62, 0.4, 0], lit: (u, v) => 0.75 + 0.25 * v,
  });
  const top = curve(o.top);
  const _h = [0];
  b.patch({
    us: steps(8), vs: [-1, -0.90, -0.60, -0.15, 0.22, 0.48, 0.70, 0.88, 1], mirror: true, shade: 1, bones,
    fn: (u, v, p) => {
      // Slices across the foot, each an arch from one edge of the sole to the other.
      // The first and last have no width at all, or there is a slot up the heel.
      const z = v > 0 ? v * toe : v * heel;
      const cv = Math.min(1, Math.abs(v));
      const th = Math.atan2(Math.pow(1 - Math.pow(cv, 2.7), 1 / 2.7), v);
      const a = [0, 0, 0], c = [0, 0, 0];
      outline(th, -0.001, a); outline(-th, -0.001, c);
      top(z / toe, _h);
      const s = Math.sin(u * Math.PI), k = Math.cos(u * Math.PI);
      const mid = (a[0] + c[0]) / 2, half = (a[0] - c[0]) / 2;
      const base = o.sole - 0.006 + spring(z);
      p[0] = mid + half * k * (1 - 0.10 * s);
      p[1] = base + Math.max(0.002, _h[0] - base) * Math.pow(s, 0.72); p[2] = z;
    },
    color: (u, v, p) => (o.tone ? o.tone(u, v, p) : o.colour), surf: o.surf,
  });
  if (o.laces) {
    for (const z of [0.052, 0.078, 0.104]) {
      b.patch({
        us: [0, 0.5, 1], vs: [0.28, 0.5, 0.72], mirror: true, shade: 0, far: 0, bones: 'footL', flip: true, color: COLOUR.rubber, surf: [LAYER.WEB, 0.8, 0.6, 0],
        fn: (u, v, p) => {
          top(z / toe, _h);
          const s = Math.sin(v * Math.PI), k = Math.cos(v * Math.PI);
          const base = o.sole - 0.006;
          p[0] = x0 + 0.003 + k * W * 0.92; p[1] = base + (_h[0] - base) * Math.pow(s, 0.72) + 0.0050 * Math.sin(u * Math.PI) + 0.0005; p[2] = z + (u - 0.5) * 0.012;
        },
      });
    }
  }
}

// ----------------------------------------------------------------- the grown-up
export function buildGrownup() {
  const K = GROWNUP;
  const b = createBuilder();
  const ey = K.eye[1];
  const skin = COLOUR.skin;

  // ------------------------------------------------------------------- head
  const H = makeSkull(K, [
    [-0.142, 0.002, 0.004, 0.002, 0.040],
    [-0.139, 0.030, 0.036, 0.026, 0.036],
    [-0.126, 0.054, 0.066, 0.044, 0.024],
    [-0.104, 0.074, 0.086, 0.060, 0.012],
    [-0.072, 0.090, 0.095, 0.078, 0.004],
    [-0.035, 0.099, 0.097, 0.092, 0.000],
    [0.005, 0.103, 0.099, 0.106, 0.000],
    [0.045, 0.105, 0.102, 0.116, 0.000],
    [0.085, 0.104, 0.100, 0.118, 0.000],
    [0.120, 0.094, 0.088, 0.108, 0.000],
    [0.150, 0.068, 0.062, 0.078, 0.000],
    [0.166, 0.004, 0.004, 0.004, 0.000],
  ], (x, y) => {
    const ax = Math.abs(x);
    // Nose: a straight bridge that swells into a rounded tip, then tucks under.
    const down = ss(0.020, -0.038, y);
    const tip = 1 - ss(-0.041, -0.063, y);
    const nose = (0.009 + 0.024 * Math.pow(down, 1.5)) * ss(0.034, 0.008, y) * tip * gauss(x, 0.0110 + 0.0100 * down);
    const wing = 0.0095 * gauss(ax - 0.0170, 0.0105) * gauss(y + 0.0440, 0.0125);
    const ridge = 0.0065 * gauss(y - 0.032, 0.018) * (1 - ss(0.055, 0.085, ax));
    const socket = -0.0100 * gauss(ax - 0.037, 0.027) * gauss(y - 0.002, 0.024);
    const cheek = 0.0100 * gauss(ax - 0.052, 0.027) * gauss(y + 0.043, 0.026);
    const muzzle = 0.0080 * gauss(x, 0.044) * gauss(y + 0.080, 0.026);
    const chin = 0.0100 * gauss(x, 0.032) * gauss(y + 0.116, 0.020);
    return nose + wing + ridge + socket + cheek + muzzle + chin;
  });
  const faceRows = [-0.142, -0.137, -0.120, -0.100, -0.082, -0.070, -0.060, -0.052, -0.045, -0.036, -0.024, -0.010, 0.004, 0.018, 0.032, 0.052, 0.090];
  b.patch({
    us: headUs(24), vs: faceRows, wrap: true, shade: 0, flesh: 1,
    fn: (u, v, o) => H.point(u, v, o),
    bones: (w, u, v, p) => { const j = ss(-0.070, -0.105, v) * ss(-0.01, 0.05, p[2]); w.push('jaw', j, 'head', 1 - j); },
    color: (u, v, p) => {
      const ax = Math.abs(p[0]);
      const rosy = 0.42 * gauss(ax - 0.055, 0.026) * gauss(v + 0.040, 0.024) + 0.26 * gauss(p[0], 0.018) * gauss(v + 0.040, 0.016);
      const c = mix3(skin, COLOUR.blush, p[2] > 0 ? rosy : 0);
      return scale3(c, 1 - 0.06 * gauss(ax - 0.036, 0.022) * gauss(v, 0.016));
    },
    surf: [LAYER.SKIN, 0.50, 0.4, 0], // Light bounces back up off a cheek and a lip; without it the underside of
    // the nose is a hole.
    lit: (u, v, p) => mix(1, 0.80, ss(0.035, 0.060, v)) + (p[2] > 0 ? 0.55 * gauss(p[0], 0.026) * gauss(v + 0.056, 0.012) : 0),
  });
  addFace(b, K, H, {
    skin, lidTint: srgb(0xc98a6c), pupil: 0.235, iris: 0.555, lidUp: 0.47, lidLo: 0.42, lash: 0.050,
    brow: { x0: 0.0145, x1: 0.0700, y: 0.0335, arch: 0.0068, drop: 0.0052, w: 0.0060 }, browColour: COLOUR.darkHair,
    mouth: { y: -0.0830, w: 0.0365, lift: 0.0150, open: 0.0200, lipU: 0.0024, lipL: 0.0040 },
    ear: { x: 0.1090, y: -0.010, z: -0.004, w: 0.021, h: 0.034 },
  });

  // ------------------------------------------------------------------ beard
  // A short, full beard: a second skin over the jaw, from one ear to the other,
  // thick where it turns under. Its upper edge runs down the cheek and round
  // below the lip; the moustache joins the two sides over the top.
  const beardTop = (a) => {
    const t = Math.abs(a);
    const lipLine = -0.1085, corner = -0.066, cheek = -0.050, burn = 0.034;
    if (t < 0.24) return lipLine + 0.004 * t * t * 17;
    if (t < 0.52) return mix(lipLine + 0.004, corner, ss(0.24, 0.52, t));
    if (t < 1.05) return mix(corner, cheek, ss(0.52, 1.05, t));
    return mix(cheek, burn, ss(1.05, 1.62, t));
  };
  const beardUs = [-1.72, -1.60, -1.42, -1.20, -1.00, -0.82, -0.68, -0.58, -0.50, -0.43, -0.36, -0.28, -0.16, 0];
  b.patch({
    us: [...beardUs, ...beardUs.slice(0, -1).reverse().map((x) => -x)], vs: [0, 0.10, 0.30, 0.55, 0.78, 0.96, 1], shade: 0, flip: true,
    fn: (u, v, o) => {
      const top = beardTop(u);
      // Down the front it wraps right under the chin, at the sides only to the
      // corner of the jaw, or it would grow down the neck.
      const low = mix(-0.1405, -0.086, ss(0.5, 1.5, Math.abs(u)));
      const y = mix(top, low, Math.pow(Math.min(1, v / 0.96), 0.9));
      // Down to the skin again all the way round its edge: left open, it is a
      // mask hung on the chin as soon as he turns away.
      const shut = (1 - ss(0.955, 1, v)) * (1 - ss(1.60, 1.72, Math.abs(u)));
      const thick = -0.0008 + (0.0016 + 0.0125 * ss(0, 0.30, v) * (1 - 0.55 * ss(0.95, 1.7, Math.abs(u)))) * shut;
      const tuft = 1 + 0.10 * Math.sin(u * 23) * ss(0.4, 1, v) + 0.07 * Math.sin(u * 41 + 1.3) * ss(0.3, 1, v);
      H.shell(u, y, thick * tuft, o);
    },
    bones: (w, u) => { const j = 1 - ss(0.55, 1.15, Math.abs(u)); w.push('jaw', j, 'head', 1 - j); },
    color: (u, v) => mix3(COLOUR.beard, skin, 0.40 * (1 - ss(0, 0.12, v))), surf: [LAYER.HAIR, 0.66, 0.9, 0],
    lit: (u, v) => 1 - 0.25 * v,
  });
  b.patch({
    us: steps(6), vs: steps(6), wrap: true, mirror: true, flip: true, shade: 0, bones: 'head', swapUV: true,
    fn: (u, v, o) => {
      const t = u * Math.PI * 2;
      // It follows the smile up at the corners before it turns down into the
      // beard. A moustache that only droops makes the whole face droop.
      const x = -0.0030 + 0.0513 * Math.pow(v, 0.95), y = -0.0690 + 0.0085 * ss(0, 0.75, v) - 0.0130 * Math.pow(v, 5);
      const k = Math.pow(Math.sin(Math.PI * clamp(0.26 + 0.64 * v, 0, 1)), 0.55);
      o[0] = x; o[1] = ey + y + Math.sin(t) * 0.0074 * k; o[2] = H.faceZ(x, clamp(y, -0.13, 0)) + 0.0004 + Math.cos(t) * 0.0074 * k;
    },
    color: COLOUR.beard, surf: [LAYER.HAIR, 0.66, 0.9, 0], lit: 0.95,
  });

  // --------------------------------------------------------------- short hair
  // Only what shows between the cap and the collar.
  const hairUs = steps(14, 1.36, Math.PI * 2 - 1.36);
  b.patch({
    us: hairUs, vs: [0, 0.30, 0.62, 0.88, 1], shade: 0, flip: true, bones: 'head',
    fn: (u, v, o) => {
      const side = Math.abs(u - Math.PI) / (Math.PI - 1.36);           // 1 by the ear, 0 behind
      const low = mix(-0.088, 0.004, ss(0.52, 0.80, side)) + 0.03 * ss(0.9, 1, side);
      const y = mix(0.074, low, v);
      // Pressed flat where the cap sits on it, or it comes through the band.
      H.shell(u, y, 0.0095 * (1 - 0.85 * ss(0.026, 0.050, y)) * Math.pow(Math.sin(Math.PI * clamp(0.32 + 0.66 * v, 0, 1)), 0.5) * (1 - 0.7 * ss(0.86, 1, side)) + 0.0006, o);
    },
    color: COLOUR.darkHair, surf: [LAYER.HAIR, 0.62, 1.0, 0],
  });

  // -------------------------------------------------------------------- cap
  const capRow = curve([
    [0.00, 0.000, 1.000, 1.0], [0.12, 0.018, 1.010, 1.0], [0.34, 0.048, 0.970, 1.0], [0.56, 0.077, 0.860, 1.0],
    [0.76, 0.097, 0.660, 1.0], [0.90, 0.107, 0.400, 1.0], [1.00, 0.110, 0.004, 1.0],
  ]);
  const _c = [0, 0, 0];
  const tilt = (z) => 0.052 + 0.085 * z;          // the band sits higher over the brow than behind
  const capPoint = (u, v, o) => {
    capRow(v, _c);
    const s = Math.sin(u), c = Math.cos(u);
    // Six panels, each blown out a little between its seams.
    const panel = 1 + 0.016 * Math.abs(Math.sin(u * 3)) * ss(0.05, 0.4, v) * (1 - ss(0.8, 1, v));
    const R = box(s, c, 0.1135, c > 0 ? 0.1150 : 0.1290, 2.2) * _c[1] * panel;
    const z = R * c - 0.002;
    o[0] = R * s; o[1] = ey + tilt(z) + _c[0] * (c > 0 ? 1 + 0.10 * c * (1 - v) : 1); o[2] = z;
  };
  b.patch({
    us: steps(24, -Math.PI, Math.PI), vs: [0, 0.05, 0.13, 0.30, 0.50, 0.70, 0.88, 1], wrap: true, shade: 1, bones: 'head',
    fn: capPoint, color: (u, v) => scale3(COLOUR.cap, v < 0.10 ? 0.84 : 1), surf: [LAYER.TWILL, 0.86, 1, 0.10],
  });
  b.patch({                                       // the button on top
    us: steps(6), vs: [0, 0.6, 1], wrap: true, shade: 0, far: 0, bones: 'head', color: scale3(COLOUR.cap, 0.8), surf: [LAYER.TWILL, 0.85, 0.5, 0],
    fn: (u, v, o) => { const t = u * Math.PI * 2, r = 0.0085 * Math.sin(v * Math.PI * 0.5); o[0] = Math.cos(t) * r; o[2] = Math.sin(t) * r - 0.002; o[1] = ey + 0.1600 + 0.006 * Math.cos(v * Math.PI * 0.5); },
  });
  // The brim: a curved bill, bent down at the sides and tipped up enough that
  // the eyes are never in the dark.
  b.patch({
    us: steps(12, -1.12, 1.12), vs: [0, 0.40, 0.75, 0.96, 1.04, 1.40, 2], shade: 1, flip: true, bones: 'head',
    fn: (u, v, o) => {
      const under = v > 1;
      const t = under ? 2 - v : v;                  // 0 at the band, 1 at the lip
      capPoint(u, 0.045, o);
      const s = Math.sin(u), c = Math.cos(u);
      const out = Math.pow(Math.cos((u / 1.12) * Math.PI * 0.5), 0.62);
      const reach = 0.088 * out * t;
      // Bent round like something that has been in a back pocket, and dipped at
      // the lip so that from above there is a peak to see.
      const bend = 0.050 * Math.pow(Math.abs(u) / 1.12, 1.8) * out * t;
      o[0] += s * reach * 0.36; o[2] += (0.30 + 0.70 * c) * reach;
      o[1] += -0.002 * t - 0.014 * t * t - bend - (under ? 0.0046 * Math.sqrt(Math.max(0, 1 - t * t * 0.9)) : 0);
    },
    color: (u, v) => (v > 1.02 ? COLOUR.capUnder : COLOUR.cap), surf: [LAYER.TWILL, 0.86, 1, 0], lit: (u, v) => (v > 1.02 ? 0.55 : 1),
  });

  // ------------------------------------------------------------------- neck
  b.patch({
    us: steps(10), vs: steps(3), wrap: true, shade: 0, flesh: 1,
    fn: (u, v, o) => {
      const t = u * Math.PI * 2, y = mix(1.440, 1.640, v), r = mix(0.060, 0.054, v) + 0.012 * ss(0.3, 0, v);
      o[0] = Math.sin(t) * r; o[1] = y; o[2] = Math.cos(t) * r * 1.02 + mix(-0.020, -0.004, v);
    },
    bones: (w, u, v, p) => { const k = ss(1.50, 1.58, p[1]), c = 1 - ss(1.45, 1.51, p[1]); w.push('chest', c, 'neck', (1 - c) * (1 - k), 'head', (1 - c) * k); },
    color: skin, surf: [LAYER.SKIN, 0.52, 0.4, 0], lit: 0.85,
  });

  // ------------------------------------------------------------------ torso
  const trunkBones = (w, u, v, p) => {
    const y = p[1], ax = Math.abs(p[0]);
    const a = ss(1.02, 1.11, y), c = ss(1.19, 1.29, y);
    const s = 0.62 * ss(0.095, 0.185, ax) * ss(1.30, 1.42, y);
    w.push('pelvis', 1 - a, 'spine', a * (1 - c), 'chest', a * c * (1 - s), p[0] > 0 ? 'clavL' : 'clavR', a * c * s);
  };
  const teeRow = curve([
    [0.888, 0.197, 0.145, 0.10], [0.930, 0.189, 0.137, 0.10], [1.05, 0.154, 0.110, 0.10], [1.16, 0.154, 0.116, 0.10], [1.28, 0.162, 0.122, 0.10],
    [1.38, 0.165, 0.112, 0.10], [1.45, 0.125, 0.088, 0.09], [1.500, 0.075, 0.066, 0.07],
  ]);
  const _t = [0, 0, 0, 0, 0];
  const teePoint = (u, y, o) => {
    teeRow(y, _t);
    const s = Math.sin(u), c = Math.cos(u), R = box(s, c, _t[0], _t[1], 2.4);
    o[0] = R * s; o[1] = y; o[2] = R * c - 0.004;
    if (y > 1.45) o[1] -= 0.018 * ss(1.45, 1.5, y) * Math.max(0, c);   // the neckline dips in front
  };
  b.patch({
    us: steps(12, -1.22, 1.22), vs: [0.930, 0.98, 1.05, 1.13, 1.21, 1.30, 1.38, 1.45, 1.500], shade: 1,
    fn: teePoint, bones: trunkBones, color: COLOUR.shirt, surf: (u, y) => [LAYER.KNIT, 0.92, 1, 0.36 - 0.14 * ss(1.1, 1.35, y)],
    lit: (u) => mix(1, 0.40, ss(0.45, 1.0, Math.abs(u))),
  });
  // Its tail, all the way round, showing a hand's breadth below the jacket. The
  // last ring turns under so that the hem has a thickness. It stands clear of the
  // shirt front right up to its top edge and then tucks in all at once: lying in
  // the same surface, two sets of facets wander through each other.
  b.patch({
    us: steps(14, -Math.PI, Math.PI), vs: [0, 0.12, 0.40, 0.86, 1], wrap: true, shade: 0, bones: 'pelvis', color: (u, v) => scale3(COLOUR.shirt, v < 0.05 ? 0.5 : 1), surf: [LAYER.KNIT, 0.92, 1, 0.30],
    fn: (u, v, o) => {
      teePoint(u, 0.888 + 0.060 * (v < 0.05 ? 0.2 : v), o);
      const k = v < 0.05 ? 0.95 : v > 0.95 ? 0.97 : 1.026 + 0.012 * Math.sin(u * 6 + 1) * (1 - v);
      o[0] *= k; o[2] *= k;
    },
    lit: (u, v) => mix(1, 0.55, ss(0.4, 0.9, v)),
  });
  b.patch({                                       // ribbed neck
    us: steps(14, -2.4, 2.4), vs: [0, 0.35, 0.7, 1, 1.8], shade: 0, bones: trunkBones, color: scale3(COLOUR.shirt, 0.86), surf: [LAYER.WEB, 0.92, 1, 0], swapUV: true,
    fn: (u, v, o) => {
      teePoint(u, 1.494, o);
      // Over the top and down the inside, so that there is an inside to see.
      const s = Math.sin(u), c = Math.cos(u), h = Math.min(1, v), back = Math.max(0, v - 1);
      const out = Math.sin(h * Math.PI) * 0.0065 - h * 0.004 - back * 0.004;
      o[0] += s * out; o[2] += c * out; o[1] += h * 0.017 - back * 0.020;
    },
  });

  // ---------------------------------------------------------------- jacket
  // Cut wider than he is and left open: it hangs from the shoulders, stands
  // clear of the shirt in front, and shows its edges.
  const JK = curve([
    // y, half width, front, back, half the gap in front
    [0.915, 0.205, 0.154, 0.156, 0.092],
    [0.960, 0.197, 0.151, 0.150, 0.088],
    [1.060, 0.182, 0.146, 0.134, 0.080],
    [1.180, 0.186, 0.148, 0.134, 0.072],
    [1.290, 0.196, 0.146, 0.140, 0.066],
    [1.365, 0.204, 0.134, 0.138, 0.062],
    [1.410, 0.190, 0.118, 0.124, 0.059],
    [1.445, 0.150, 0.102, 0.106, 0.057],
    [1.475, 0.110, 0.088, 0.092, 0.055],
    [1.505, 0.084, 0.078, 0.082, 0.053],
  ]);
  const _j = [0, 0, 0, 0];
  /** u: -1 his right front edge, 0 the spine, +1 his left front edge. */
  const jacket = (u, y, lift, o) => {
    JK(y, _j);
    const open = Math.atan2(_j[3], _j[1] * 0.96);
    const th = Math.PI + u * (Math.PI - open);
    const s = Math.sin(th), c = Math.cos(th);
    const R = box(s, c, _j[0], c > 0 ? _j[1] : _j[2], 2.5) + lift;
    o[0] = -R * s; o[1] = y; o[2] = R * c - 0.006;
    // The fronts stand away from the chest and roll outward at the edge.
    const edge = ss(0.70, 1, Math.abs(u));
    o[2] += 0.014 * edge * edge * (1 - ss(1.40, 1.5, y));
    // Leather buckles where he bends: soft swags round the waist.
    o[2] += (c < 0 ? -1 : 1) * 0.0040 * Math.sin(y * 62 + 3 * Math.abs(s)) * (1 - ss(1.12, 1.24, y)) * Math.abs(c);
  };
  const jacketBones = (w, u, v, p) => {
    const f = ss(0.60, 0.92, Math.abs(u)) * ss(1.32, 1.02, p[1]) * 0.85;
    trunkBones(w, u, v, p);
    if (f <= 0) return;
    // The loose front takes its weight from whichever trunk bone had least.
    for (let i = 1; i < 8; i += 2) w[i] *= 1 - f;
    let m = 0;
    for (let i = 2; i < 8; i += 2) if (w[i + 1] < w[m + 1]) m = i;
    w[m] = p[0] > 0 ? 'swingL' : 'swingR'; w[m + 1] = f;
  };
  const jUs = [-1, -0.95, -0.88, -0.78, -0.68, -0.58, -0.47, -0.35, -0.23, -0.115, 0, 0.115, 0.23, 0.35, 0.47, 0.58, 0.68, 0.78, 0.88, 0.95, 1];
  const quilt = (u, y) => [LAYER.QUILT, 0.40, 1.0, 0.20 * (1 - ss(1.05, 1.25, y))];
  b.patch({
    us: jUs, vs: [0.948, 1.00, 1.06, 1.12, 1.18, 1.25, 1.30, 1.352], shade: 1, flip: true, bones: jacketBones,
    fn: (u, y, o) => jacket(u, y, 0, o), color: COLOUR.jacket, surf: quilt,
  });
  // Smooth leather round the hem, and the yoke: a plain panel over the
  // shoulders, laid ON the quilting, so that it has an edge to catch the light.
  b.patch({
    us: jUs, vs: [0.914, 0.920, 0.945, 0.952], shade: 0, flip: true, bones: jacketBones, color: scale3(COLOUR.jacket, 0.92), surf: [LAYER.GRAIN, 0.42, 0.5, 0],
    fn: (u, y, o) => jacket(u, y, y < 0.916 || y > 0.950 ? -0.002 : 0.0045, o),
  });
  b.patch({
    us: jUs, vs: [1.340, 1.346, 1.366, 1.392, 1.416, 1.442, 1.472, 1.508], shade: 1, flip: true, bones: trunkBones, color: scale3(COLOUR.jacket, 1.04), surf: [LAYER.GRAIN, 0.36, 0.7, 0.10],
    fn: (u, y, o) => jacket(u, y, y < 1.343 ? -0.004 : 0.0075, o),
  });
  // The lining, seen up the open front.
  b.patch({
    us: [0.55, 0.78, 0.93, 1.0], vs: [0.916, 1.02, 1.14, 1.26, 1.37, 1.47], mirror: true, shade: 0, bones: jacketBones, color: COLOUR.lining, surf: [LAYER.TWILL, 0.7, 0.5, 0.4],
    fn: (u, y, o) => jacket(u, y, -0.006, o), lit: (u) => 0.35 + 0.5 * ss(0.7, 1, u),
  });

  // Stand-up collar, a little open at the throat.
  const collar = (u, v, o) => {
    // v runs up the outside, over the top and down the inside.
    const h = v < 1 ? v : 2 - v;
    jacket(u, 1.500, 0.004, o);
    const s = o[0], c = o[2] + 0.004;
    const rise = 0.066 * (1 - 0.26 * ss(0.62, 1, Math.abs(u)));
    const k = 1 + 0.02 * h + 0.10 * h * ss(0.6, 1, Math.abs(u));
    const inn = v > 1 ? 0.0075 * Math.min(1, (v - 1) * 6) : 0;
    const r = Math.hypot(s, c) || 1;
    o[0] = s * k - (s / r) * inn; o[2] = c * k - 0.004 - (c / r) * inn;
    o[1] = 1.496 + rise * h + (v > 0.94 && v < 1.06 ? 0.002 : 0) - 0.010 * (c > 0 ? c / r : 0) * (1 - h);
  };
  const neckBones = (w, u, v, p) => { const k = 0.45 * ss(1.51, 1.56, p[1]); w.push('chest', 1 - k, 'neck', k); };
  b.patch({
    us: [-1, -0.9, -0.76, -0.6, -0.42, -0.21, 0, 0.21, 0.42, 0.6, 0.76, 0.9, 1], vs: [0, 0.5, 0.94, 1, 1.06, 1.6, 1.95], shade: 1, flip: true, bones: neckBones,
    fn: collar, color: (u, v) => (v > 1.02 ? scale3(COLOUR.lining, 1.5) : scale3(COLOUR.jacket, 1.04)), surf: [LAYER.GRAIN, 0.36, 1, 0], lit: (u, v) => (v > 1.02 ? 0.55 : 1),
  });

  // THE ZIPS. Broader than real ones, because this is the line the eye follows
  // from twelve metres away: the two bright edges are what say "open jacket".
  const zipSurf = [LAYER.WEB, 0.55, 1.4, 0];
  b.patch({
    us: steps(5), vs: [0.914, 0.96, 1.03, 1.12, 1.21, 1.30, 1.40, 1.49, 1.53, 1.566], wrap: true, mirror: true, shade: 0, color: COLOUR.zip, surf: zipSurf, glow: 0.35,
    bones: (w, u, v, p) => (v > 1.50 ? neckBones(w, u, v, p) : jacketBones(w, 1, v, p)),
    fn: (u, v, o) => {
      const t = u * Math.PI * 2;
      if (v <= 1.495) jacket(1, v, 0, o); else collar(1, clamp((v - 1.496) / 0.0488, 0, 0.98), o);
      const n = Math.cos(t), a = Math.sin(t);
      o[0] += a * 0.0185 + 0.0035; o[2] += n * 0.0085 + 0.0070 - a * 0.0050;
    },
  });
  b.patch({                                       // and the short one on his chest
    us: steps(5), vs: [0, 0.04, 0.5, 0.96, 1], wrap: true, shade: 0, color: COLOUR.zip, surf: zipSurf, glow: 0.35, bones: 'chest',
    fn: (u, v, o) => {
      const t = u * Math.PI * 2, k = v < 0.02 || v > 0.98 ? 0.2 : 1;
      jacket(mix(0.70, 0.865, v), mix(1.318, 1.286, v), 0.002, o);
      o[1] += Math.sin(t) * 0.0090 * k; o[2] += Math.cos(t) * 0.0052 * k;
    },
  });

  // ---------------------------------------------------------------- sleeves
  const LA = K.upperArm, LF = K.foreArm;
  const sleeve = curve([
    [-0.038, 0.002, 0.002], [-0.031, 0.026, 0.036], [-0.012, 0.045, 0.062], [0.020, 0.058, 0.074], [0.060, 0.063, 0.075], [0.120, 0.062, 0.069], [0.200, 0.058, 0.063], [0.262, 0.056, 0.060],
    [0.286, 0.057, 0.062], [0.330, 0.056, 0.060], [0.420, 0.050, 0.053], [0.500, 0.043, 0.045], [0.545, 0.040, 0.042],
  ]);
  const _s = [0, 0];
  const armBones = (w, d) => {
    if (d < 0.09) { const k = ss(-0.030, 0.070, d); w.push('clavL', 1 - k, 'armL', k); } else hinge(w, 'armL', 'foreL', d - LA, 0.050);
  };
  const sleevePoint = (u, d, lift, o) => {
    sleeve(d, _s);
    const t = u * Math.PI * 2 + Math.PI;             // the join runs down the inside
    // Rucked at the elbow and pushed up a touch at the wrist.
    const ruck = 0.0035 * Math.sin(d * 105) * (gauss(d - LA, 0.07) + 0.8 * ss(LA + LF * 0.55, LA + LF, d));
    armPoint(K, d, t, _s[0] + lift + ruck, _s[1] + lift + ruck, o, 0.004 * gauss(d - LA, 0.1) * -1);
  };
  b.patch({
    us: steps(11), vs: [-0.038, -0.031, -0.014, 0.012, 0.045, 0.095, 0.160, 0.230, 0.286, 0.335, 0.420, 0.505], wrap: true, mirror: true, shade: 1,
    fn: (u, d, o) => sleevePoint(u, d, 0, o), bones: (w, u, d) => armBones(w, d), color: COLOUR.jacket,
    surf: (u, d) => [LAYER.QUILT, 0.40, 1.0, 0.12 + 0.20 * gauss(d - LA, 0.08)],
  });
  b.patch({                                       // plain cuff, turned in at the end
    us: steps(10), vs: [0.496, 0.502, 0.538, 0.547, 0.520], wrap: true, mirror: true, shade: 0, bones: 'foreL', color: scale3(COLOUR.jacket, 0.92), surf: [LAYER.GRAIN, 0.40, 0.5, 0],
    fn: (u, d, o) => {
      // The last ring goes back up inside, so the end of the sleeve is a hole.
      sleevePoint(u, d, d === 0.496 || (d > 0.495 && d < 0.499) ? -0.002 : d < 0.545 && d > 0.53 ? 0.004 : 0.0040, o);
    },
  });
  addHand(b, K, skin, 1.0, 1.10);

  // --------------------------------------------------------------- trousers
  const leg = curve([
    // y, half width, half depth, outward, forward
    [0.030, 0.0660, 0.0800, 0.004, 0.004], [0.080, 0.0640, 0.0760, 0.002, 0.000], [0.180, 0.0620, 0.0690, 0, -0.004], [0.320, 0.0670, 0.0730, 0, -0.004],
    [0.440, 0.0700, 0.0740, 0, 0.002], [0.505, 0.0730, 0.0770, 0, 0.006], [0.580, 0.0760, 0.0810, 0, 0.004], [0.700, 0.0850, 0.0930, 0, 0.002],
    [0.830, 0.0940, 0.1080, -0.002, 0], [0.930, 0.0960, 0.1160, -0.004, -0.002],
  ]);
  const _l = [0, 0, 0, 0];
  const legBones = (w, u, v, p) => {
    const y = p[1];
    if (y > 0.66) { const k = ss(0.98, 0.80, y); w.push('pelvis', 1 - k, 'thighL', k); } else hinge(w, 'shinL', 'thighL', y - K.knee, 0.055);
  };
  const legPoint = (u, y, lift, o) => {
    leg(y, _l);
    const t = u * Math.PI * 2 - Math.PI / 2;
    // Worn-in trousers: concertinaed at the knee and stacked on the shoe.
    const ruck = 0.0022 * Math.sin(y * 78 + 1.4 * Math.sin(t)) * (0.7 * gauss(y - K.knee + 0.03, 0.07) + 1.0 * ss(0.22, 0.07, y));
    const s = Math.sin(t), c = Math.cos(t);
    const R = box(s, c, _l[0] + ruck + lift, _l[1] + ruck + lift, 2.25);
    o[0] = K.hip[0] + _l[2] + R * s; o[1] = y; o[2] = R * c + _l[3];
  };
  const cloth = (u, y) => [LAYER.TWILL, 0.90, 1, 0.13 + 0.22 * gauss(y - K.knee, 0.09) + 0.26 * ss(0.22, 0.08, y)];
  b.patch({
    us: steps(10), vs: [0.034, 0.075, 0.125, 0.200, 0.320, 0.430, 0.505, 0.580, 0.700, 0.830, 0.930], wrap: true, mirror: true, shade: 1,
    fn: (u, y, o) => legPoint(u, y, 0, o), bones: legBones, color: COLOUR.trousers, surf: cloth,
  });
  b.patch({                                       // the hem, turned up inside
    us: steps(10), vs: [0, 1], wrap: true, mirror: true, shade: 0, far: 0, flip: true, bones: 'shinL', color: scale3(COLOUR.trousers, 0.5), surf: [LAYER.TWILL, 0.9, 0.5, 0], lit: 0.4,
    fn: (u, v, o) => { legPoint(u, 0.034, -0.012 * v, o); o[1] += 0.030 * v; },
  });
  // The seat closes the top of the two legs, and stays up above the hem of the
  // shirt. From there down the legs touch and need no help; any lower and it
  // shows as a shape of its own.
  const hips = curve([[0.897, 0.150, 0.060, 0.080], [0.915, 0.172, 0.096, 0.112], [0.950, 0.174, 0.112, 0.130], [1.020, 0.160, 0.106, 0.112]]);
  b.patch({
    us: steps(14, -Math.PI, Math.PI), vs: [0.897, 0.910, 0.930, 1.020], wrap: true, shade: 1, bones: 'pelvis', color: COLOUR.trousers, surf: [LAYER.TWILL, 0.9, 1, 0.25],
    fn: (u, y, o) => { hips(y, _j); const s = Math.sin(u), c = Math.cos(u), R = box(s, c, _j[0], c > 0 ? _j[1] : _j[2], 2.3); o[0] = R * s; o[1] = y; o[2] = R * c - 0.002; },
  });

  addShoe(b, K, {
    sole: 0.030, soleColour: COLOUR.rubber, colour: COLOUR.trainer, laces: true, surf: [LAYER.TWILL, 0.72, 1.2, 0],
    top: [[-0.40, 0.080], [-0.30, 0.104], [-0.05, 0.118], [0.16, 0.110], [0.36, 0.092], [0.60, 0.075], [0.82, 0.066], [0.94, 0.056], [1.0, 0.036]],
    // A white toe bumper and a paler heel tab, so the shoe reads as a trainer.
    tone: (u, v) => (v > 0.90 ? COLOUR.rubber : v < -0.78 ? scale3(COLOUR.trainer, 1.7) : COLOUR.trainer),
  });

  b.occlude([
    [0, 1.70, 0, 0.105], [0, 1.80, 0.02, 0.10], [0, 1.795, 0.150, 0.045], [0, 1.36, 0, 0.13], [0, 1.18, 0, 0.13], [0, 0.98, 0, 0.13],
    [0.235, 1.28, 0, 0.055], [-0.235, 1.28, 0, 0.055], [0.235, 1.10, 0, 0.05], [-0.235, 1.10, 0, 0.05],
    [0.094, 0.72, 0, 0.085], [-0.094, 0.72, 0, 0.085], [0.094, 0.50, 0, 0.07], [-0.094, 0.50, 0, 0.07], [0.094, 0.25, 0, 0.065], [-0.094, 0.25, 0, 0.065],
  ]);
  return b.finish();
}

// ----------------------------------------------------------------------- the kid
export function buildKid() {
  const K = KID;
  const b = createBuilder();
  const ey = K.eye[1];
  const skin = COLOUR.kidSkin;

  const H = makeSkull(K, [
    [-0.108, 0.002, 0.003, 0.002, 0.034],
    [-0.1055, 0.024, 0.030, 0.022, 0.030],
    [-0.095, 0.046, 0.058, 0.040, 0.018],
    [-0.076, 0.069, 0.078, 0.058, 0.007],
    [-0.050, 0.087, 0.087, 0.076, 0.001],
    [-0.018, 0.096, 0.089, 0.092, 0.000],
    [0.020, 0.100, 0.092, 0.107, 0.000],
    [0.060, 0.102, 0.096, 0.116, 0.000],
    [0.100, 0.094, 0.089, 0.110, 0.000],
    [0.135, 0.068, 0.064, 0.080, 0.000],
    [0.152, 0.004, 0.004, 0.004, 0.000],
  ], (x, y) => {
    const ax = Math.abs(x);
    const down = ss(0.006, -0.030, y);
    const tip = 1 - ss(-0.026, -0.048, y);
    // A button: hardly any bridge, all tip, and no hard edge under it.
    const nose = (0.0035 + 0.0175 * down * down) * ss(0.016, -0.004, y) * tip * gauss(x, 0.0090 + 0.0060 * down);
    const wing = 0.0055 * gauss(ax - 0.0125, 0.0085) * gauss(y + 0.0315, 0.0105);
    const ridge = 0.0040 * gauss(y - 0.034, 0.018) * (1 - ss(0.055, 0.085, ax));
    const socket = -0.0105 * gauss(ax - 0.039, 0.027) * gauss(y, 0.024);
    const cheek = 0.0125 * gauss(ax - 0.052, 0.029) * gauss(y + 0.044, 0.025);
    const muzzle = 0.0060 * gauss(x, 0.036) * gauss(y + 0.064, 0.020);
    const chin = 0.0080 * gauss(x, 0.020) * gauss(y + 0.092, 0.013);
    return nose + wing + ridge + socket + cheek + muzzle + chin;
  });
  b.patch({
    us: headUs(24), vs: [-0.108, -0.104, -0.091, -0.077, -0.064, -0.054, -0.045, -0.038, -0.031, -0.022, -0.010, 0.004, 0.020, 0.040, 0.070, 0.105], wrap: true, shade: 0, flesh: 1,
    fn: (u, v, o) => H.point(u, v, o),
    bones: (w, u, v, p) => { const j = ss(-0.052, -0.082, v) * ss(-0.01, 0.05, p[2]); w.push('jaw', j, 'head', 1 - j); },
    color: (u, v, p) => {
      const ax = Math.abs(p[0]);
      const rosy = 0.50 * gauss(ax - 0.055, 0.026) * gauss(v + 0.040, 0.022) + 0.42 * gauss(p[0], 0.013) * gauss(v + 0.034, 0.012);
      const c = mix3(skin, COLOUR.blush, p[2] > 0 ? rosy : 0);
      return scale3(c, 1 - 0.04 * gauss(ax - 0.039, 0.022) * gauss(v, 0.016));
    },
    surf: [LAYER.SKIN, 0.48, 0.35, 0], lit: (u, v, p) => mix(1, 0.80, ss(0.04, 0.09, v)) + (p[2] > 0 ? 0.55 * gauss(p[0], 0.020) * gauss(v + 0.040, 0.010) : 0),
  });
  addFace(b, K, H, {
    skin, lidTint: srgb(0xd89c80), pupil: 0.250, iris: 0.590, lidUp: 0.555, lidLo: 0.470, lash: 0.045,
    brow: { x0: 0.0190, x1: 0.0640, y: 0.0415, arch: 0.0060, drop: 0.0046, w: 0.0038 }, browColour: scale3(COLOUR.kidHair, 0.62),
    mouth: { y: -0.0595, w: 0.0285, lift: 0.0110, open: 0.0165, lipU: 0.0021, lipL: 0.0028 },
    ear: { x: 0.1060, y: -0.012, z: -0.004, w: 0.0185, h: 0.0280 },
  });

  // ------------------------------------------------------------------- hair
  // A cap of hair close to the skull, and then the locks: flat tapering
  // tongues that each set off from the crown and go their own way. The mess is
  // in the locks; the cap is only there so that no scalp shows between them.
  const edge = curve([[0, 0.078], [0.55, 0.074], [0.95, 0.052], [1.30, 0.016], [1.62, 0.006], [2.0, -0.046], [2.5, -0.074], [3.1416, -0.082]]);
  const _g = [0];
  b.patch({
    us: headUs(20), vs: [0, 0.12, 0.34, 0.60, 0.84, 1], wrap: true, shade: 1, bones: 'head', flip: false,
    fn: (u, v, o) => {
      edge(Math.min(Math.PI, Math.abs(u)), _g);
      const y = mix(_g[0], 0.1515, Math.pow(v, 0.8));
      H.shell(u, y, 0.0015 + 0.0150 * ss(0, 0.22, v), o);
    },
    color: scale3(COLOUR.kidHair, 0.80), surf: [LAYER.HAIR, 0.58, 0.8, 0], lit: (u, v) => 0.6 + 0.4 * v,
  });
  const R = rng(8);
  const lock = (th0, y0, dth, dy, w, lift, flick, tone) => {
    const col = scale3(COLOUR.kidHair, tone);
    const _x = [0, 0, 0], _y = [0, 0, 0];
    // Where the middle of the lock is at v, which way is across it and which is
    // out. Worked out once for each ring of it, not once for each point.
    const kept = [new Float64Array(11), new Float64Array(11)], keptV = [NaN, NaN];
    let next = 0;
    const frame = (v) => {
      if (keptV[0] === v) return kept[0];
      if (keptV[1] === v) return kept[1];
      const f = kept[next]; keptV[next] = v; next ^= 1;
      const th = th0 + dth * Math.pow(v, 1.15), y = y0 + dy * v;
      const h = 0.0100 + lift * Math.sin(Math.PI * Math.min(1, v * 0.86 + 0.06)) + flick * v * v * v;
      H.shell(th, y, h, _x);
      H.shell(th + dth * 0.02 + 0.0001, y + dy * 0.02 + 0.0001, h, _y);
      // Across the lock: square to the way it flows and to the way out of the skull.
      const fx = _y[0] - _x[0], fy = _y[1] - _x[1], fz = _y[2] - _x[2];
      const cx = _x[0], cy = _x[1] - (ey + 0.02), cz = _x[2];
      const ax = fy * cz - fz * cy, ay = fz * cx - fx * cz, az = fx * cy - fy * cx;
      const k = v < 0.4 ? mix(0.50, 1, ss(0, 0.4, v)) : Math.pow(Math.max(0, 1 - Math.pow((v - 0.4) / 0.6, 1.55)), 1.05);
      f[0] = _x[0]; f[1] = _x[1]; f[2] = _x[2]; f[3] = ax; f[4] = ay; f[5] = az;
      f[6] = (w * k) / (Math.hypot(ax, ay, az) || 1); f[7] = (w * 0.36 * k) / (Math.hypot(cx, cy, cz) || 1);
      f[8] = cx; f[9] = cy; f[10] = cz;
      return f;
    };
    b.patch({
      us: steps(5), vs: [0, 0.24, 0.52, 0.80, 1], wrap: true, shade: 0, far: [2, 2], bones: 'head', color: (u, v) => scale3(col, 0.74 + 0.40 * v), surf: [LAYER.HAIR, 0.52, 0.55, 0], flip: true,
      lit: (u, v) => 0.85 + 0.15 * v,
      fn: (u, v, o) => {
        const f = frame(v), t = u * Math.PI * 2;
        const a = Math.cos(t) * f[6], n = Math.sin(t) * f[7];
        o[0] = f[0] + f[3] * a + f[8] * n; o[1] = f[1] + f[4] * a + f[9] * n; o[2] = f[2] + f[5] * a + f[10] * n;
      },
    });
  };
  // The fringe sweeps across from his left parting, no two pieces the same.
  const FR = [[0.66, 0.30], [0.45, 0.34], [0.25, 0.40], [0.05, 0.42], [-0.15, 0.40], [-0.36, 0.36], [-0.57, 0.30]];
  FR.forEach(([a, sweep], i) => lock(a + 0.26, 0.126 - 0.005 * (i & 1), -sweep - 0.12 * R(), -0.068 - 0.010 * R() - 0.008 * (i % 3), 0.0235, 0.012, 0.003 + 0.006 * R(), 0.94 + 0.20 * R()));
  // Down over the temples, the tops of the ears and the nape, in two staggered
  // rows, so that every gap between two locks has another behind it.
  for (const s of [1, -1]) {
    lock(s * 0.92, 0.114, s * 0.16, -0.088, 0.0225, 0.008, 0.005, 0.92 + 0.14 * R());
    lock(s * 1.24, 0.110, s * 0.14, -0.106, 0.0235, 0.009, 0.006, 0.92 + 0.14 * R());
    lock(s * 1.58, 0.106, s * 0.18, -0.112, 0.0250, 0.010, 0.008, 0.92 + 0.14 * R());
    for (let i = 0; i < 3; i++) lock(s * (1.98 + 0.42 * i), 0.104, s * 0.10, -0.152 - 0.012 * i - 0.010 * R(), 0.0300, 0.010, 0.008 + 0.006 * R(), 0.90 + 0.14 * R());
    for (let i = 0; i < 2; i++) lock(s * (2.18 + 0.44 * i), 0.128, s * 0.16, -0.118 - 0.020 * R(), 0.0290, 0.015, 0.006 + 0.008 * R(), 0.98 + 0.14 * R());
  }
  lock(3.12, 0.120, 0.05, -0.165, 0.0300, 0.013, 0.012, 1.0);
  // The crown: a whorl, with a few short ends standing up where he slept on it.
  for (let i = 0; i < 9; i++) lock(i * 0.698 + 0.3, 0.1475 - 0.004 * (i % 3), 0.62, -0.040 - 0.018 * R(), 0.0215, 0.012, (i % 4 === 1 ? 0.016 : 0.004) + 0.005 * R(), 0.98 + 0.18 * R());

  // -------------------------------------------------------------- neck, shirt
  b.patch({
    us: steps(9), vs: steps(3), wrap: true, shade: 0, flesh: 1,
    fn: (u, v, o) => {
      // Opening out at the bottom into what shows where the jacket crosses over.
      const t = u * Math.PI * 2, y = mix(0.868, 1.075, v), k = ss(0.955, 0.870, y), r = 0.0380 + 0.024 * k;
      o[0] = Math.sin(t) * r; o[1] = y; o[2] = Math.cos(t) * r * (1 + 0.10 * k) - 0.003 + 0.004 * k;
    },
    bones: (w, u, v, p) => { const k = ss(0.99, 1.04, p[1]), c = 1 - ss(0.955, 0.99, p[1]); w.push('chest', c, 'neck', (1 - c) * (1 - k), 'head', (1 - c) * k); },
    color: skin, surf: [LAYER.SKIN, 0.5, 0.6, 0], lit: 0.85,
  });
  const trunkBones = (w, u, v, p) => {
    const y = p[1], ax = Math.abs(p[0]);
    const a = ss(0.665, 0.735, y), c = ss(0.775, 0.845, y);
    const s = 0.6 * ss(0.06, 0.115, ax) * ss(0.85, 0.925, y);
    w.push('pelvis', 1 - a, 'spine', a * (1 - c), 'chest', a * c * (1 - s), p[0] > 0 ? 'clavL' : 'clavR', a * c * s);
  };
  // Drawn in by the belt and let out below it, where the tails hang loose.
  const tee = curve([
    [0.566, 0.140, 0.106, 0.110], [0.600, 0.134, 0.101, 0.105], [0.640, 0.124, 0.094, 0.098], [0.680, 0.110, 0.086, 0.086], [0.704, 0.104, 0.081, 0.080], [0.728, 0.107, 0.085, 0.082],
    [0.780, 0.114, 0.091, 0.084], [0.850, 0.119, 0.086, 0.086], [0.900, 0.122, 0.077, 0.082], [0.925, 0.115, 0.068, 0.072], [0.944, 0.082, 0.058, 0.060], [0.968, 0.050, 0.047, 0.049],
  ]);
  const _t = [0, 0, 0];
  /** How far the neck of it is cut down in front. */
  const teeDrop = (u, y) => 0.072 * ss(0.905, 0.968, y) * gauss(u, 0.52);
  const teePoint = (u, y, o) => {
    tee(y, _t);
    const s = Math.sin(u), c = Math.cos(u);
    const wave = 1 + 0.030 * Math.sin(u * 7 + 0.8) * ss(0.66, 0.57, y);
    const R2 = box(s, c, _t[0], c > 0 ? _t[1] : _t[2], 2.35) * wave;
    o[0] = R2 * s; o[1] = y - teeDrop(u, y); o[2] = R2 * c - 0.003;
  };
  b.patch({
    us: steps(16, -Math.PI, Math.PI), vs: [0.566, 0.605, 0.655, 0.688, 0.720, 0.750, 0.800, 0.855, 0.895, 0.916, 0.932, 0.946, 0.968], wrap: true, shade: 1,
    fn: teePoint, bones: trunkBones, color: COLOUR.blackKnit, surf: (u, y) => [LAYER.KNIT, 0.90, 0.45, 0.50 - 0.2 * ss(0.8, 0.9, y)],
  });
  b.patch({                                       // the underside of the tails
    us: steps(16, -Math.PI, Math.PI), vs: [0, 1], wrap: true, shade: 0, flip: true, bones: 'pelvis', color: scale3(COLOUR.blackKnit, 0.6), surf: [LAYER.KNIT, 0.9, 0, 0], lit: 0.4,
    fn: (u, v, o) => { teePoint(u, 0.566 + 0.03 * v, o); o[0] *= 1 - 0.10 * v; o[2] *= 1 - 0.10 * v; },
  });
  // The jacket's edges: from behind the neck, over the collar bones, one across
  // the other and down under the belt.
  const lapel = curve([[0, 3.1416, 0.972], [0.16, 2.25, 0.974], [0.30, 1.38, 0.966], [0.44, 0.78, 0.930], [0.60, 0.40, 0.878], [0.78, 0.06, 0.806], [1, -0.36, 0.708]]);
  const _p = [0, 0], _p2 = [0, 0];
  for (const side of [-1, 1]) {
    const over = side > 0 ? 0.0095 : 0.0055;
    b.patch({
      us: [-1, -0.82, 0, 0.82, 1], vs: [0, 0.09, 0.18, 0.28, 0.38, 0.48, 0.60, 0.74, 0.88, 1], shade: 0, flip: side > 0, far: [2, 2], bones: trunkBones,
      color: (u) => scale3(COLOUR.blackKnit, Math.abs(u) > 0.9 ? 1.2 : 2.1), surf: [LAYER.WEB, 0.80, 0.7, 0], swapUV: true,
      fn: (u, v, o) => {
        lapel(v, _p); lapel(Math.min(1, v + 0.01), _p2);
        if (v > 0.985) lapel(v - 0.01, _p2);
        tee(clamp(_p[1], 0.566, 0.968), _t);
        const way = v > 0.985 ? -1 : 1, r = (_t[0] + _t[1]) * 0.5;
        const da = (_p2[0] - _p[0]) * r * way, dy = (_p2[1] - _p[1]) * way, l = Math.hypot(da, dy) || 1, w = 0.0150 * u;
        const at = (_p[0] + (-dy / l) * w / r) * side, y = _p[1] + (da / l) * w;
        teePoint(at, Math.min(y, 0.968), o);
        const drop = teeDrop(at, Math.min(y, 0.968));
        const out = (Math.abs(u) > 0.9 ? 0.0005 : over) * (1 - 0.9 * ss(0.90, 1, v));
        o[0] += Math.sin(at) * out; o[2] += Math.cos(at) * out; o[1] += drop + Math.max(0, y - 0.968);
      },
    });
  }

  // ------------------------------------------------------------------- arms
  const LA = K.upperArm, LF = K.foreArm;
  const slv = curve([[-0.024, 0.002, 0.002], [-0.019, 0.019, 0.026], [-0.006, 0.032, 0.042], [0.018, 0.041, 0.050], [0.070, 0.045, 0.051], [0.118, 0.050, 0.054]]);
  const _s = [0, 0, 0];
  const armBones = (w, d) => {
    if (d < 0.060) { const k = ss(-0.020, 0.045, d); w.push('clavL', 1 - k, 'armL', k); } else hinge(w, 'armL', 'foreL', d - LA, 0.034);
  };
  b.patch({
    us: steps(12), vs: [-0.024, -0.019, -0.007, 0.012, 0.040, 0.075, 0.112, 0.118], wrap: true, mirror: true, shade: 1,
    fn: (u, d, o) => { slv(d, _s); armPoint(K, d, u * Math.PI * 2 + Math.PI, _s[0], _s[1], o); },
    bones: (w, u, d) => armBones(w, d), color: COLOUR.blackKnit, surf: [LAYER.KNIT, 0.90, 0.45, 0.55],
  });
  b.patch({
    us: steps(10), vs: [0, 1], wrap: true, mirror: true, shade: 0, bones: 'armL', color: scale3(COLOUR.blackKnit, 0.5), surf: [LAYER.KNIT, 0.9, 0, 0], lit: 0.4,
    fn: (u, v, o) => { slv(0.118, _s); armPoint(K, 0.118 - 0.02 * v, u * Math.PI * 2 + Math.PI, _s[0] - 0.012 * v, _s[1] - 0.012 * v, o); },
  });
  const arm = curve([[0.050, 0.0330, 0.0350, 0], [0.110, 0.0310, 0.0330, 0], [0.160, 0.0280, 0.0290, -0.001], [0.186, 0.0285, 0.0295, -0.002], [0.222, 0.0285, 0.0300, 0], [0.270, 0.0255, 0.0270, 0], [0.325, 0.0195, 0.0225, 0], [0.352, 0.0180, 0.0215, 0]]);
  b.patch({
    us: steps(8), vs: [0.060, 0.120, 0.160, 0.186, 0.215, 0.255, 0.305, 0.345], wrap: true, mirror: true, shade: 1, flesh: 1,
    fn: (u, d, o) => { arm(d, _s); armPoint(K, d, u * Math.PI * 2 + Math.PI, _s[0], _s[1], o, _s[2]); },
    bones: (w, u, d) => armBones(w, d), color: (u, d) => mix3(skin, COLOUR.blush, 0.16 * gauss(d - LA, 0.025)), surf: [LAYER.SKIN, 0.5, 0.6, 0],
  });
  addHand(b, K, skin, 0.70, 1.12);

  // ----------------------------------------------------------------- shorts
  const sh = curve([
    [0.338, 0.0740, 0.0800, 0.006], [0.390, 0.0730, 0.0790, 0.005], [0.460, 0.0730, 0.0800, 0.002], [0.540, 0.0700, 0.0830, 0], [0.612, 0.0560, 0.0780, -0.002],
  ]);
  const legBones = (w, u, v, p) => {
    const y = p[1];
    // Below the thigh the shorts hang free of the knee, so only half follows it.
    if (y > 0.45) { const k = ss(0.640, 0.520, y); w.push('pelvis', 1 - k, 'thighL', k); } else { const k = 0.45 * ss(0.40, 0.33, y); w.push('thighL', 1 - k, 'shinL', k); }
  };
  const shortsPoint = (u, y, lift, o) => {
    sh(y, _t);
    const t = u * Math.PI * 2 - Math.PI / 2, s = Math.sin(t), c = Math.cos(t);
    const R2 = box(s, c, _t[0] + lift, _t[1] + lift, 2.2) * (1 + 0.025 * Math.sin(t * 5 + 1) * ss(0.46, 0.34, y));
    o[0] = K.hip[0] + _t[2] + R2 * s; o[1] = y; o[2] = R2 * c + 0.002;
  };
  b.patch({
    us: steps(12), vs: [0.338, 0.345, 0.400, 0.460, 0.530, 0.612], wrap: true, mirror: true, shade: 1,
    fn: (u, y, o) => shortsPoint(u, y, 0, o), bones: legBones, color: COLOUR.black, surf: [LAYER.TWILL, 0.72, 0.7, 0.32],
  });
  b.patch({
    us: steps(12), vs: [0, 1], wrap: true, mirror: true, shade: 0, flip: true, bones: legBones, color: scale3(COLOUR.black, 0.5), surf: [LAYER.TWILL, 0.9, 0, 0], lit: 0.4,
    fn: (u, v, o) => { shortsPoint(u, 0.338, -0.014 * v, o); o[1] += 0.030 * v; },
  });
  const hips = curve([[0.556, 0.104, 0.046, 0.066], [0.590, 0.114, 0.080, 0.090], [0.640, 0.106, 0.080, 0.084]]);
  b.patch({
    us: steps(12, -Math.PI, Math.PI), vs: [0.556, 0.590, 0.640], wrap: true, shade: 0, bones: 'pelvis', color: COLOUR.black, surf: [LAYER.TWILL, 0.74, 0.7, 0.4],
    fn: (u, y, o) => { hips(y, _t); const s = Math.sin(u), c = Math.cos(u), R2 = box(s, c, _t[0], c > 0 ? _t[1] : _t[2], 2.3); o[0] = R2 * s; o[1] = y; o[2] = R2 * c - 0.002; },
  });

  // --------------------------------------------------------------- the belt
  // One solid colour, wound round and tied in front, with both ends hanging.
  const beltSurf = [LAYER.WEB, 0.62, 1.2, 0];
  const beltAt = 0.704;
  b.patch({
    us: steps(20, -Math.PI, Math.PI), vs: [0, 0.16, 0.5, 0.84, 1], wrap: true, shade: 0, color: COLOUR.belt, surf: beltSurf, bones: (w) => w.push('pelvis', 0.5, 'spine', 0.5),
    fn: (u, v, o) => {
      teePoint(u, beltAt, o);
      const s = Math.sin(u), c = Math.cos(u);
      const out = 0.0150 * Math.pow(Math.sin(Math.PI * clamp(0.05 + 0.90 * v, 0, 1)), 0.35) - 0.003;
      o[0] += s * out; o[2] += c * out; o[1] = beltAt + (v - 0.5) * 0.037 - 0.006 * Math.max(0, c);
    },
  });
  const front = 0.081 + 0.008;
  b.patch({                                       // the knot
    us: steps(8), vs: [0, 0.22, 0.5, 0.78, 1], wrap: true, shade: 0, flip: true, bones: (w) => w.push('pelvis', 0.5, 'spine', 0.5), color: scale3(COLOUR.belt, 1.08), surf: beltSurf,
    fn: (u, v, o) => {
      const t = u * Math.PI * 2, a = (v - 0.5) * Math.PI;
      const R2 = Math.pow(Math.max(0, Math.cos(a)), 0.55);
      o[0] = Math.sin(a) * 0.0235; o[1] = beltAt - 0.007 + Math.sin(t) * 0.0180 * R2 * (1 + 0.12 * Math.sin(a * 2)); o[2] = front + 0.007 + Math.cos(t) * 0.0145 * R2;
    },
  });
  b.patch({                                       // the two ends
    us: steps(4), vs: [0, 0.06, 0.36, 0.68, 0.97, 1], wrap: true, mirror: true, shade: 0, color: COLOUR.belt, surf: beltSurf, swapUV: true,
    bones: (w, u, v) => { const k = ss(0, 0.25, v); w.push('swingL', k, 'pelvis', 1 - k); },
    fn: (u, v, o) => {
      const t = u * Math.PI * 2 + Math.PI / 4;
      const flat = v > 0.98 ? 0.1 : 1;
      const cx = 0.012 + 0.058 * v - 0.012 * v * v, cy = beltAt - 0.014 - 0.165 * v, cz = front + 0.006 + 0.020 * Math.sin(Math.min(1, v * 1.6) * Math.PI * 0.5);
      const a = Math.cos(t) * 1.414 * 0.0172 * (v < 0.1 ? 0.8 : 1), n = Math.sin(t) * 1.414 * 0.0032 * flat;
      o[0] = cx + a * 0.95; o[1] = cy + a * 0.28; o[2] = cz + n;
    },
  });

  // ---------------------------------------------------------- legs and feet
  const calf = curve([
    [0.052, 0.0290, 0.0320, 0.000], [0.110, 0.0290, 0.0320, -0.003], [0.165, 0.0345, 0.0390, -0.008], [0.225, 0.0390, 0.0440, -0.010],
    [0.285, 0.0370, 0.0395, -0.004], [0.336, 0.0400, 0.0425, 0.004], [0.400, 0.0440, 0.0480, 0.002], [0.460, 0.0500, 0.0540, 0],
  ]);
  const calfPoint = (u, y, lift, o) => {
    calf(y, _t);
    const t = u * Math.PI * 2 - Math.PI / 2, s = Math.sin(t), c = Math.cos(t);
    o[0] = K.hip[0] + (_t[0] + lift) * s; o[1] = y; o[2] = (_t[1] + lift) * c + _t[2] + 0.004 * gauss(y - 0.336, 0.03) * Math.max(0, c);
  };
  const shank = (w, u, v, p) => hinge(w, 'shinL', 'thighL', p[1] - K.knee, 0.038);
  b.patch({
    us: steps(9), vs: [0.170, 0.225, 0.280, 0.312, 0.340, 0.372, 0.440], wrap: true, mirror: true, shade: 0, flesh: 1,
    fn: (u, y, o) => calfPoint(u, y, 0, o), bones: shank, color: (u, y, p) => mix3(skin, COLOUR.blush, 0.30 * gauss(y - 0.338, 0.022) * (p[2] > 0 ? 1 : 0)), surf: [LAYER.SKIN, 0.5, 0.6, 0],
  });
  b.patch({                                       // the socks, with a ribbed top
    us: steps(10), vs: [0.050, 0.095, 0.140, 0.176, 0.184, 0.186], wrap: true, mirror: true, shade: 0,
    fn: (u, y, o) => calfPoint(u, y, y > 0.185 ? 0.0005 : 0.0042 + 0.0010 * Math.sin(y * 150), o),
    bones: (w, u, v, p) => hinge(w, 'footL', 'shinL', p[1] - K.ankle, 0.018), color: scale3(COLOUR.blackKnit, 1.25), surf: [LAYER.WEB, 0.95, 1, 0.3], swapUV: true,
  });
  addShoe(b, K, {
    sole: 0.014, soleColour: scale3(COLOUR.blackShoe, 0.7), colour: COLOUR.blackShoe, surf: [LAYER.GRAIN, 0.48, 0.7, 0],
    top: [[-0.40, 0.052], [-0.30, 0.074], [-0.05, 0.082], [0.20, 0.070], [0.42, 0.054], [0.65, 0.045], [0.85, 0.041], [0.95, 0.034], [1.0, 0.020]],
  });

  b.occlude([
    [0, 1.10, 0, 0.10], [0, 1.18, 0, 0.09], [0, 0.88, 0, 0.09], [0, 0.78, 0, 0.09], [0, 0.65, 0, 0.09],
    [0.155, 0.82, 0, 0.032], [-0.155, 0.82, 0, 0.032], [0.066, 0.47, 0, 0.066], [-0.066, 0.47, 0, 0.066], [0.066, 0.38, 0, 0.062], [-0.066, 0.38, 0, 0.062],
    [0.066, 0.22, 0, 0.035], [-0.066, 0.22, 0, 0.035],
  ]);
  return b.finish();
}
