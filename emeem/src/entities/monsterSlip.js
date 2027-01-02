/**
 * THE PROTECTOR LOSES HIS FEET. Two poses, laid over the one he walks in: at nothing
 * they change nothing, and every step between is a real one.
 *
 *   slip  his feet are somewhere he did not send them. He bends his knees, runs on the
 *         spot, leans back against it, and both arms go round like a windmill.
 *   sit   they have gone. Legs out in front, hands up, and he slides; then he leans
 *         forward over his knees and pushes himself up.
 *
 *   bonk  a stone came down on his head. Over on his back with his legs in the air, and
 *         his head hits the ground; then he sits up, holds it in both hands and sways.
 *
 * monster.js says how much of which (state.monster.slip, .sitT, .bonkT); this only bends him.
 */
import { CONFIG } from '../core/config.js';

const ICE = CONFIG.ice.protector;
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t) => t * t * (3 - 2 * t);
const ramp = (a, b, v) => ease(clamp01((v - a) / (b - a)));
/** Seconds after the stone: flat on his back, still there, and sitting up again. */
const FLAT = 0.30, STAYS = 0.95, UP = 1.45;
/** How far down his behind has to go to touch the ice. */
const DOWN = 1.00;

/**
 * @param {object} limbs  his two sides, { sg, thigh, shin, foot, arm, fore, ... }
 * @param {Function} B    a bone by name
 * @param {object} rig    what he stands in
 * @param {Function} plant keeps a sole out of the ground by bending the knee
 */
export function createSlip(limbs, B, rig, plant) {
  let phase = 0;
  let slipAmt = 0;
  let sitAmt = 0;
  let was = 0;          // sitting last time
  let bump = 0;         // the landing, 1 to 0

  let hold = 0;         // hands on his head, 0 to 1
  const out = { update, reset() { slipAmt = sitAmt = was = bump = hold = 0; out.daze = out.wince = 0; }, daze: 0, wince: 0 };

  function update(step, slip, sitT, bonk = 0) {
    slipAmt += (clamp01(slip) - slipAmt) * (1 - Math.exp(-9 * step));
    const down = sitT > ICE.rise;
    // Down at once, and up in his own time.
    const to = down ? 1 : ease(clamp01(sitT / ICE.rise));
    sitAmt = down ? sitAmt + (to - sitAmt) * (1 - Math.exp(-13 * step)) : Math.min(sitAmt, to);
    if (down && !was) bump = 1;
    was = down;
    bump = Math.max(0, bump - step * 1.9);
    const lie = bonk > 0 ? ramp(0.02, FLAT, bonk) * (1 - ramp(STAYS, UP, bonk)) : 0;
    hold += ((bonk > STAYS - 0.1 ? 1 : 0) - hold) * (1 - Math.exp(-(bonk > 0 ? 7 : 4) * step));
    out.wince = bonk > 0 ? 1 - ramp(STAYS, STAYS + 0.35, bonk) : 0;
    out.daze = hold > 0.01 ? hold : 0;
    if (slipAmt < 0.002 && sitAmt < 0.002) return 0;
    phase = (phase + step * (9 + 5 * slipAmt)) % (TAU * 4);

    const hips = B('hips'), spine = B('spine'), chest = B('chest');
    const k = slipAmt * (1 - sitAmt);
    if (k > 0.002) {
      const w = Math.sin(phase * 0.5);
      rig.position.y = lerp(rig.position.y, -0.10, k);
      rig.rotation.z = lerp(rig.rotation.z, w * 0.13, k);
      hips.rotation.x = lerp(hips.rotation.x, 0.16 + 0.10 * Math.sin(phase * 0.37), k);
      spine.rotation.z = lerp(spine.rotation.z, -w * 0.16, k);
      chest.rotation.z = lerp(chest.rotation.z, -w * 0.10, k);
      for (let i = 0; i < 2; i++) {
        const J = limbs[i], sg = J.sg;
        const a = phase + (sg > 0 ? Math.PI * 0.8 : 0);
        // Right round, out to the side: over the top in front and down behind.
        J.arm.rotation.x = lerp(J.arm.rotation.x, 1.15 + 1.45 * Math.sin(a), k);
        J.arm.rotation.z = lerp(J.arm.rotation.z, sg * (0.85 + 0.45 * Math.cos(a)), k);
        J.arm.rotation.y = lerp(J.arm.rotation.y, 0, k);
        J.fore.rotation.x = lerp(J.fore.rotation.x, 0.22, k);
        J.fing.rotation.z = lerp(J.fing.rotation.z, sg * 0.10, k);
        J.tip.rotation.z = lerp(J.tip.rotation.z, 0, k);
        // Little quick steps that get him nowhere.
        const r = Math.sin(phase * 1.5 + (sg > 0 ? Math.PI : 0));
        J.thigh.rotation.x = lerp(J.thigh.rotation.x, 0.16 + 0.34 * r, k);
        J.thigh.rotation.z = lerp(J.thigh.rotation.z, sg * 0.20, k);
        J.shin.rotation.x = lerp(J.shin.rotation.x, -0.42 - 0.28 * r, k);
        J.foot.rotation.x = lerp(J.foot.rotation.x, 0.26 - 0.06 * r, k);
        J.foot.rotation.z = lerp(J.foot.rotation.z, -sg * 0.20, k);
        plant(J);
      }
    }
    const s = sitAmt;
    if (s > 0.002) {
      // Getting up he comes forward over his knees; going down there is no time for that.
      const up = down ? 0 : Math.sin(Math.PI * s);
      const hop = Math.sin(bump * Math.PI * 2) * bump * 0.10;
      rig.position.y = lerp(rig.position.y, -DOWN + Math.max(0, hop), s);
      rig.rotation.z = lerp(rig.rotation.z, Math.sin(phase * 0.31) * 0.05, s);
      hips.rotation.x = lerp(hips.rotation.x, 0.30 - 0.95 * up, s);
      hips.rotation.z = lerp(hips.rotation.z, 0, s);
      spine.rotation.x = lerp(spine.rotation.x, 0.06 - 0.25 * up, s);
      chest.rotation.x = lerp(chest.rotation.x, -0.22 + 0.10 * up, s);
      for (let i = 0; i < 2; i++) {
        const J = limbs[i], sg = J.sg;
        const a = phase * 0.9 + (sg > 0 ? 2.1 : 0);
        // First they fly up; then they are held out for balance; then pushed on.
        const fly = bump;
        J.arm.rotation.x = lerp(J.arm.rotation.x, lerp(0.35 + 0.30 * Math.sin(a) + 1.5 * fly, 0.95, up), s);
        J.arm.rotation.z = lerp(J.arm.rotation.z, sg * lerp(1.02 + 0.26 * Math.cos(a), 0.30, up), s);
        J.arm.rotation.y = lerp(J.arm.rotation.y, 0, s);
        J.fore.rotation.x = lerp(J.fore.rotation.x, 0.30 + 0.2 * up, s);
        J.hand.rotation.x = lerp(J.hand.rotation.x, 0, s);
        J.fing.rotation.z = lerp(J.fing.rotation.z, sg * 0.06, s);
        J.tip.rotation.z = lerp(J.tip.rotation.z, 0, s);
        const kick = Math.sin(phase * 0.6 + (sg > 0 ? 1.7 : 0));
        J.thigh.rotation.x = lerp(J.thigh.rotation.x, 1.44 + 0.07 * kick + 0.18 * fly, s);
        J.thigh.rotation.z = lerp(J.thigh.rotation.z, sg * 0.20, s);
        J.thigh.rotation.y = lerp(J.thigh.rotation.y, -sg * 0.22, s);
        J.shin.rotation.x = lerp(J.shin.rotation.x, -0.10 - 0.12 * Math.max(0, kick) - 1.25 * up, s);
        J.foot.rotation.x = lerp(J.foot.rotation.x, 0.10 - 0.25 * up, s);
        J.toe.rotation.x = lerp(J.toe.rotation.x, 0.15, s);
        if (s < 0.75) plant(J);
      }
      if (lie > 0.002 || hold > 0.002) bonked(s, lie, up, bonk);
    }
    return sitAmt;
  }
  /** Over all of that, when it was a stone: see above. */
  function bonked(s, lie, up, t) {
    const hips = B('hips'), spine = B('spine'), chest = B('chest');
    // His head hits the ground, and comes up off it once.
    const thump = t > FLAT ? Math.abs(Math.sin((t - FLAT) * 15)) * Math.exp(-(t - FLAT) * 9) : 0;
    const k = lie * s, h = hold * s * (1 - 0.75 * up), sway = Math.sin(t * 4.6);
    rig.position.y += 0.22 * k;
    hips.rotation.x = lerp(hips.rotation.x, 1.46 - 0.34 * thump, k);
    spine.rotation.x = lerp(spine.rotation.x, 0.04, k);
    chest.rotation.x = lerp(chest.rotation.x, 0.06 + 0.10 * thump, k);
    hips.rotation.z += 0.10 * sway * h;
    chest.rotation.z = lerp(chest.rotation.z, -0.13 * sway, h);
    chest.rotation.x = lerp(chest.rotation.x, -0.30 + 0.05 * Math.sin(t * 9.2), h);
    for (let i = 0; i < 2; i++) {
      const J = limbs[i], sg = J.sg, kick = Math.sin(t * 13 + (sg > 0 ? 2.4 : 0)) * Math.exp(-t * 1.6);
      // Legs in the air, arms flung wide.
      J.thigh.rotation.x = lerp(J.thigh.rotation.x, 2.05 + 0.34 * kick, k);
      J.shin.rotation.x = lerp(J.shin.rotation.x, -0.75 - 0.35 * kick, k);
      J.arm.rotation.x = lerp(J.arm.rotation.x, 0.25, k);
      J.arm.rotation.z = lerp(J.arm.rotation.z, sg * 1.50, k);
      J.fore.rotation.x = lerp(J.fore.rotation.x, 0.35, k);
      // Both hands up to where it hurts, and rubbing.
      const rub = Math.sin(t * 8.5 + (sg > 0 ? 1.3 : 0));
      // (The angles are worked out: with these his fingers lie on the top of it.)
      J.clav.rotation.z = lerp(J.clav.rotation.z, 0, h);
      J.arm.rotation.x = lerp(J.arm.rotation.x, 1.44 + 0.05 * rub, h);
      J.arm.rotation.y = lerp(J.arm.rotation.y, sg * 0.99, h);
      J.arm.rotation.z = lerp(J.arm.rotation.z, sg * 1.62, h);
      J.fore.rotation.x = lerp(J.fore.rotation.x, 2.10 + 0.09 * rub, h);
      J.hand.rotation.x = lerp(J.hand.rotation.x, 0.35, h);
    }
  }
  return out;
}
