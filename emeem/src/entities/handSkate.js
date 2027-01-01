/**
 * THE HAND ON SKATES: index and middle finger are the two legs, the others are folded
 * out of the way, the thumb is held out for balance. Everyone has walked a hand along
 * a table on those two fingers; here they have boots on.
 *
 * It says where the two boots are, on the ground in GROUP space, and how the palm is
 * carried over them; hand.js blends from its run into this and back (update() returns
 * how much). entities/skates.js hangs the boots on `feet` and reads from them where the
 * blades cut.
 */
import { INSIDE } from './skateShape.js';

const TAU = Math.PI * 2;
/** How much bigger than life the boots are: a fingertip has to go in, and a phone has to show it. */
export const BOOT = 1.34;
const WIDE = 0.235;            // half the distance between the two
const FRONT = -0.30;           // how far ahead of the middle of the hand they stand
/** Upright: wrist on top and knuckles in front, the way a hand walks on two fingers. It is
 *  the one pose in which the chase camera sees the legs, and with them the skates. */
const PALM = { x: 0.20, y: 1.30, z: 0.10, pitch: -1.08, wrist: 0.46, sway: 0.26 };

const damp = (a, b, r, dt) => a + (b - a) * (1 - Math.exp(-r * dt));
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => t * t * (3 - 2 * t);

export function createSkating(T, U) {
  const feet = [new T.Group(), new T.Group()];
  for (const f of feet) { f.rotation.order = 'YXZ'; f.scale.setScalar(BOOT * U); }
  const palm = { x: 0, y: 0, z: 0, pitch: 0, tilt: 0, wrist: 0, sway: 0 };
  let amt = 0, phase = 0, push = 0, lean = 0, stop = 0, up = 0;

  /** @param {object} o { skates, push, edge, stop, grounded } */
  function update(step, o) {
    amt = damp(amt, o.skates > 0.5 ? 1 : 0, 9, step);
    if (amt < 0.001) { amt = 0; return 0; }
    if (amt > 0.999) amt = 1;
    stop = damp(stop, clamp01(o.stop || 0), 14, step);
    lean = damp(lean, Math.max(-1, Math.min(1, o.edge || 0)), 8, step);
    push = damp(push, clamp01(o.push || 0) * (1 - 0.75 * Math.abs(lean)) * (1 - stop) * (o.grounded ? 1 : 0), 5, step);
    up = damp(up, o.grounded ? 0 : 1, 13, step);
    phase = (phase + step * TAU * 1.05) % TAU;
    const hard = Math.abs(lean);
    for (let k = 0; k < 2; k++) {
      const sg = k ? 1 : -1, f = feet[k];
      const u = ((phase / TAU) + (k ? 0.5 : 0)) % 1;
      // Half the time out and back with your weight on it, half picked up and brought home.
      const e = (u < 0.5 ? smooth(u * 2) : 1 - smooth(u * 2 - 1)) * push;
      const carry = u < 0.5 ? 0 : Math.sin((u - 0.5) * TAU) * push;
      f.position.set(
        (sg * (WIDE + 0.21 * e + 0.05 * hard + 0.06 * stop) + 0.05 * lean) * U,
        (0.11 * carry + 0.24 * up) * U,
        // In a turn the inner one goes ahead; standing across it, they are side by side.
        (FRONT + 0.36 * e + (1 - push) * (1 - stop) * sg * 0.06 - sg * lean * 0.13) * U,
      );
      f.rotation.set(-0.16 * carry + 0.35 * up, -sg * (0.08 + 0.50 * e) * (1 - hard * 0.8), sg * 0.20 * e - lean * 0.52 + stop * 0.34);
    }
    const sway = Math.sin(phase) * push;
    palm.x = PALM.x + 0.07 * sway + 0.30 * lean - 0.24 * stop;
    palm.y = PALM.y - 0.07 * push - 0.10 * hard - 0.12 * stop + 0.10 * up;
    palm.z = PALM.z - 0.06 * push;
    palm.pitch = PALM.pitch - 0.10 * push;
    palm.tilt = -0.05 * sway - 0.48 * lean + 0.34 * stop;
    palm.wrist = PALM.wrist;
    palm.sway = PALM.sway + 0.06 * sway;
    return amt;
  }

  /** Where the middle of that fingertip goes, in GROUP space: into the boot. */
  function inside(k, pad, out) {
    return out.set(0, INSIDE * BOOT * U + pad, 0).applyEuler(feet[k].rotation).add(feet[k].position);
  }
  return { feet, palm, update, inside };
}
