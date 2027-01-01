/**
 * learn/rest.js - the Protector sits down, yawns, and goes to sleep.
 *
 * Laid over the pose he has already been given this frame, as the swimming in
 * entities/monsterFace.js is, and reached by the names of his bones. So nothing
 * in him had to change for it, and in every other part of the game nothing of
 * this is ever called.
 */
const lerp = (a, b, k) => a + (b - a) * k;
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const ease = (t) => { const k = t < 0 ? 0 : t > 1 ? 1 : t; return k * k * (3 - 2 * k); };
const SIDES = [['L', -1], ['R', 1]];
const NAMES = ['clav', 'arm', 'fore', 'hand', 'fing', 'tip', 'thigh', 'shin', 'foot', 'toe', 'lidU', 'lidD'];

/** @param {THREE.Object3D} body  the Protector as he stands in the scene */
export function createRest(body) {
  const B = {};
  body.traverse((o) => { if (o.isBone) B[o.name] = o; });
  if (!B.hips) return { pose() {}, reset() {}, get down() { return 0; } };
  const rig = B.hips.parent;
  let shown = rig; while (shown.parent && shown.userData.portraitDrop === undefined) shown = shown.parent;
  const legs = SIDES.map(([s, sg]) => { const J = { sg }; for (const n of NAMES) J[n] = B[n + s]; return J; });
  const mouths = []; body.traverse((o) => { if (o.morphTargetInfluences && o.morphTargetInfluences.length === 3) mouths.push(o.morphTargetInfluences); });
  let sit = 0, lie = 0, t = 0;

  /**
   * After his own update. `how` is '' to be up, 'sit' for dazed, 'yawn' and 'sleep'.
   * `yawn` is 0..1, how wide.
   */
  function pose(dt, how, yawn = 0) {
    t += dt;
    sit = damp(sit, how === 'sit' ? 1 : 0, how === 'sit' ? 9 : 5, dt);
    lie = damp(lie, how === 'sleep' ? 1 : 0, 2.4, dt);
    if (sit < 0.002 && lie < 0.002 && yawn < 0.002) { rig.rotation.x = 0; rig.position.x = 0; return; }
    const k = ease(sit), d = ease(lie), swim = t * 2.1;
    const { hips, spine, chest } = B;
    /* Down on his bottom with his legs out in front of him, and everything above
     * the hips going slowly round. */
    rig.position.y = lerp(rig.position.y, -1.02, k);
    rig.rotation.z = lerp(rig.rotation.z, 0, k);
    hips.rotation.x = lerp(hips.rotation.x, 0.16 + 0.05 * Math.cos(swim), k);
    hips.rotation.z = lerp(hips.rotation.z, 0.06 * Math.sin(swim), k);
    spine.rotation.x = lerp(spine.rotation.x, -0.06 + 0.07 * Math.cos(swim - 0.5), k);
    spine.rotation.z = lerp(spine.rotation.z, 0.08 * Math.sin(swim - 0.5), k);
    chest.rotation.x = lerp(chest.rotation.x, -0.10 + 0.07 * Math.cos(swim - 1), k);
    chest.rotation.z = lerp(chest.rotation.z, 0.09 * Math.sin(swim - 1), k);
    for (const J of legs) {
      J.thigh.rotation.set(lerp(J.thigh.rotation.x, 1.50, k), lerp(J.thigh.rotation.y, -J.sg * 0.16, k), lerp(J.thigh.rotation.z, J.sg * 0.24, k));
      J.shin.rotation.x = lerp(J.shin.rotation.x, -0.16, k);
      J.foot.rotation.x = lerp(J.foot.rotation.x, 0.10, k);
      J.toe.rotation.x = lerp(J.toe.rotation.x, 0.15, k);
      // Hands flat on the ground beside him, holding on to it.
      J.arm.rotation.set(lerp(J.arm.rotation.x, -0.20, k), lerp(J.arm.rotation.y, 0, k), lerp(J.arm.rotation.z, J.sg * 0.34, k));
      J.fore.rotation.x = lerp(J.fore.rotation.x, 0.42, k);
      J.hand.rotation.x = lerp(J.hand.rotation.x, 0.9, k);
    }
    /* On his side, knees up, one hand under his cheek, which is his chest. */
    const br = Math.sin(t * 1.25);
    rig.rotation.z = lerp(rig.rotation.z, 1.50, d);
    rig.rotation.x = -0.10 * d;
    rig.position.y = lerp(rig.position.y, 0.53 + 0.012 * br, d);
    rig.position.x = 1.55 * d;
    hips.rotation.x = lerp(hips.rotation.x, -0.10, d); spine.rotation.x = lerp(spine.rotation.x, -0.16, d); chest.rotation.x = lerp(chest.rotation.x, -0.12 + 0.03 * br, d);
    for (const J of legs) {
      const top = J.sg < 0 ? 1 : 0;
      J.thigh.rotation.set(lerp(J.thigh.rotation.x, 0.95 + 0.25 * top, d), lerp(J.thigh.rotation.y, 0, d), lerp(J.thigh.rotation.z, J.sg * 0.02, d));
      J.shin.rotation.x = lerp(J.shin.rotation.x, -1.35 - 0.2 * top, d);
      J.foot.rotation.x = lerp(J.foot.rotation.x, -0.35, d);
      J.arm.rotation.set(lerp(J.arm.rotation.x, top ? 0.75 : 1.25, d), lerp(J.arm.rotation.y, 0, d), lerp(J.arm.rotation.z, J.sg * (top ? 0.18 : 0.10), d));
      J.fore.rotation.x = lerp(J.fore.rotation.x, top ? 0.85 : 1.35, d);
    }
    // Dazed is half shut, asleep is shut, and a yawn screws them up.
    const shut = Math.max(0.45 * k, d, ease(yawn * 2));
    for (const J of legs) { J.lidU.rotation.x = lerp(J.lidU.rotation.x, -0.20, shut); J.lidD.rotation.x = lerp(J.lidD.rotation.x, -0.225, shut); }
    if (yawn > 0) {
      const y = ease(yawn);
      for (const m of mouths) m[1] = Math.max(m[1], 0.85 * y);
      const jaw = B.jawD, up = B.jawU;
      if (jaw) { jaw.position.y -= 0.174 * y; jaw.rotation.x += 0.136 * y; }
      if (up) up.position.y += 0.044 * y;
      chest.rotation.x += 0.20 * y; spine.rotation.x += 0.10 * y;
      // One arm goes up and back with it.
      const J = legs[1];
      J.arm.rotation.x = lerp(J.arm.rotation.x, 2.5, y * (1 - d)); J.fore.rotation.x = lerp(J.fore.rotation.x, 1.1, y * (1 - d));
    }
    // His own little picture looks for him where he would be standing.
    if (shown.userData.portraitDrop !== undefined) shown.userData.portraitDrop = Math.max(0, -rig.position.y);
  }
  return { pose, reset() { sit = lie = 0; rig.rotation.x = 0; rig.position.x = 0; }, get down() { return Math.max(sit, lie); } };
}
