/**
 * HOW THINGS MOVE ON ICE. Numbers only, no scene: the hand, the hand on skates and
 * the Protector all get their next velocity here, once per 120 Hz step, and
 * tools/ice-node.mjs drives the same three functions without a browser.
 *
 * All three are the same idea. On land you get the velocity you ask for almost at
 * once; on ice you can only CHANGE the one you have, by so many metres a second each
 * second. How many is the whole difference between them:
 *   on foot     a little: wide curves, and a long way to stop
 *   on skates   a lot, but only sideways: the edge turns you without costing speed
 *   Protector   next to nothing: he goes where he was going
 */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** What came out: the new velocity, and how hard it was worked for (for the lean, the dust and the traces). */
export const newGlide = () => ({ x: 0, z: 0, edge: 0, stop: 0 });

/**
 * Towards a wanted velocity, no faster than `rate` allows. Everything on two feet.
 */
function toward(x, z, tx, tz, rate, dt, out) {
  const dx = tx - x, dz = tz - z, need = Math.hypot(dx, dz);
  const k = need > rate * dt ? (rate * dt) / need : 1;
  out.x = x + dx * k; out.z = z + dz * k;
  return need;
}

/** Nobody pushing: it runs out, slowly, and does come to a stop. */
function runOut(x, z, drag, rub, dt, out) {
  const s = Math.hypot(x, z);
  const n = Math.max(0, s * Math.exp(-drag * dt) - rub * dt);
  const k = s > 1e-6 ? n / s : 0;
  out.x = x * k; out.z = z * k;
}

/**
 * ON FOOT.
 * @param {number} ice  0 land .. 1 clear ice, and the grip goes over smoothly between
 * @param {number} land what the ground gives you without ice, m/s2
 */
export function walkOn(I, ice, land, x, z, tx, tz, push, dt, out) {
  out.stop = 0;
  if (push) {
    toward(x, z, tx, tz, land + (I.grip - land) * ice, dt, out);
    out.edge = 0;
  } else {
    runOut(x, z, I.drag, I.rub, dt, out);
    out.edge = 0;
  }
  return out;
}

/**
 * ON SKATES. You steer the way you GO, not the speed: as far round as the edge will
 * hold, at no cost. Only when you ask to go back the way you came do the blades turn
 * across and bite; then you stop in three metres and push off again.
 * @param {number} dx,dz  where you want to go, length 0..1
 * @param {number} top    m/s at full push
 */
export function skateOn(I, x, z, dx, dz, top, dt, out) {
  const S = I.skate;
  const s = Math.hypot(x, z), m = Math.hypot(dx, dz);
  out.edge = 0; out.stop = 0;
  if (m < 1e-3) { runOut(x, z, S.drag, S.rub, dt, out); return out; }
  const ux = dx / m, uz = dz / m, want = top * Math.min(1, m);
  // Standing, or as good as: there is no way to turn yet, so push straight off.
  if (s < S.slow) { toward(x, z, ux * want, uz * want, S.push, dt, out); return out; }
  const vx = x / s, vz = z / s;
  const along = vx * ux + vz * uz, across = vx * uz - vz * ux;
  const off = Math.atan2(across, along);              // radians still to turn
  const back = smooth(-0.35, -0.80, along);           // 1: you want to go back where you came from
  const rate = Math.min(S.turn, S.hold / s) * (1 - back);
  const a = Math.max(-rate * dt, Math.min(rate * dt, off));
  const c = Math.cos(a), n = Math.sin(a);
  // A turn costs a little, or the fastest way across would be to wiggle.
  const hard = clamp01(Math.abs(off) / 0.5) * (1 - back);
  let v = s;
  if (v < want) v = Math.min(want, v + S.push * (1 - back) * dt);
  else v = Math.max(want, v - (v - want) * 1.5 * dt - S.rub * dt);
  v = Math.max(0, v - (S.stop * back + S.scrub * hard) * dt);
  out.x = (vx * c - vz * n) * v; out.z = (vx * n + vz * c) * v;
  out.edge = Math.sign(off) * hard * clamp01(s / top);
  out.stop = back * clamp01(s / (top * 0.5));
  return out;
}

/**
 * THE PROTECTOR. Too heavy for his feet: what he wants and what he does come apart,
 * and how far apart is how much he paddles with his arms (out.edge, 0..1).
 */
export function slipOn(I, ice, x, z, tx, tz, far, dt, out) {
  const P = I.protector;
  // Left a long way behind he gets a better footing, or he would never be back.
  const grip = P.grip + P.farGrip * far;
  const need = toward(x, z, tx, tz, 90 + (grip - 90) * Math.pow(ice, 0.25), dt, out);
  out.edge = ice * clamp01((need - 0.8) / Math.max(2.5, Math.hypot(tx, tz)));
  out.stop = 0;
  return out;
}

/** Sitting on the ice: nothing but his own weight to stop him. */
export function slideOn(I, x, z, dt, out) {
  runOut(x, z, 0.05, I.protector.sitRub, dt, out);
  out.edge = 0; out.stop = 0;
  return out;
}

/** How much of it is ice underfoot: full a couple of metres in from the edge, so that the first step is no surprise. */
export const iceGrip = (wet) => clamp01(wet * 4);

/**
 * SWEETS TO GLIDE ALONG. Strewn about, they make you stop and turn, which is the one
 * thing ice will not let you do. So out there they are threaded on long curves that lie
 * side by side, and what you must not take lies half way between two of them.
 * @returns {object} out, moved onto the nearest curve
 */
export function onCurve(I, x, z, between, out) {
  const w = I.sweets;
  out.z = Math.round(z / w.step) * w.step;
  const sway = Math.sin(out.z / w.wave) * w.sway;
  const at = (x - sway) / w.lane - (between ? 0.5 : 0);
  out.x = (Math.round(at) + (between ? 0.5 : 0)) * w.lane + sway;
  return out;
}
