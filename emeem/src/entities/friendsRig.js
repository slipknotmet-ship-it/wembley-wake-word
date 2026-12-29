import * as THREE from 'three';
import { ARM_BIND, BONES, GROWNUP, KID, PARENT, SWING_PARENT, buildGrownup, buildKid, jointsOf } from './friendsBody.js';

/**
 * entities/friendsRig.js  -  how the grown-up and the kid move.
 *
 * THE FEET ARE IN CHARGE. A walk cycle played on the spot and dragged across
 * the ground always slides, because the clip knows nothing about the speed it
 * is dragged at. Here each foot is put down at a place in the WORLD and stays
 * there, exactly there, until it is picked up again; the legs are solved to
 * reach it and the hips ride on whatever the legs allow. Speeding up, slowing
 * down, turning and stopping all fall out of where the next step is put, and
 * there is no speed at which a planted shoe can skate.
 *
 * Everything above the hips is layered on the same step clock: hips turn with
 * the leading leg, shoulders against it, arms swing late, the head stays level.
 *
 * Facing +Z at heading 0; forward is (sin h, cos h). No allocation per frame.
 */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => clamp(v, 0, 1);
const mix = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
export const wrapPi = (a) => a - TAU * Math.round(a / TAU);

const X = new THREE.Vector3(1, 0, 0);
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _b = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _inv = new THREE.Quaternion(), _foot = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

/** How each of them walks. Small legs take more steps to cover the same path. */
const GAIT = {
  grownup: { cyc0: 0.72, cyc1: 0.250, side: 0.082, toeOut: 0.13, lift: 0.045, sway: 0.021, armOut: 0.17, armSwing: 0.42, hop: 0.030, bounce: 0.0 },
  kid: { cyc0: 0.92, cyc1: 0.420, side: 0.056, toeOut: 0.07, lift: 0.045, sway: 0.014, armOut: 0.20, armSwing: 0.62, hop: 0.045, bounce: 0.075 },
};

/**
 * Turns a direction for the upper arm and a direction for the forearm to fold
 * toward into the arm bone's rotation. Poses written this way read like stage
 * directions, and an elbow can never end up bending backwards.
 */
const BIND = {};
for (const s of [1, -1]) {
  _y.set(-s * Math.sin(ARM_BIND), Math.cos(ARM_BIND), 0); _z.set(0, 0, 1); _x.crossVectors(_y, _z);
  BIND[s] = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_x, _y, _z)).invert();
}
function aimArm(out, s, dir, fold) {
  _y.copy(dir).normalize().negate();
  _z.copy(fold).addScaledVector(_y, -fold.dot(_y)).normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)).multiply(BIND[s]);
}

/** `ground(x, z)` is how high the ground is there: flat but for the dunes. */
export function createFriend(kind, material, ground = () => 0) {
  const K = kind === 'kid' ? KID : GROWNUP;
  const G = GAIT[kind];
  const kid = kind === 'kid';
  const data = kid ? buildKid() : buildGrownup();
  const J = jointsOf(K);

  // ---------------------------------------------------------------- the mesh
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(data.normal, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(data.color, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(data.uv, 2));
  geo.setAttribute('aSurf', new THREE.BufferAttribute(data.surf, 4));
  geo.setAttribute('aLit', new THREE.BufferAttribute(data.lit, 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(data.skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(data.skinWeight, 4));
  geo.setIndex(new THREE.BufferAttribute(data.index, 1));
  geo.setDrawRange(0, data.count);

  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = kind;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Its shadow is drawn from a coarse set of triangles at the tail of the same
  // index: at five centimetres to a shadow texel nobody can count the fingers.
  mesh.onBeforeShadow = () => geo.setDrawRange(data.count, data.shadeCount);
  mesh.onAfterShadow = () => geo.setDrawRange(0, data.count);
  // Given, not measured: three would otherwise skin every vertex on the CPU the
  // first time it asked whether this is on screen.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, K.height * 0.52, 0), K.height * 0.78);

  const bone = {};
  for (const n of BONES) {
    const o = new THREE.Bone();
    o.name = n;
    const parent = PARENT[n] || (n === 'pelvis' ? null : SWING_PARENT[kind]);
    const p = J[n], q = parent ? J[parent] : null;
    o.position.set(p[0] - (q ? q[0] : 0), p[1] - (q ? q[1] : 0), p[2] - (q ? q[2] : 0));
    bone[n] = o;
    (parent ? bone[parent] : mesh).add(o);
  }
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(BONES.map((n) => bone[n])), new THREE.Matrix4());
  bone.head.scale.setScalar(K.headScale);

  // ------------------------------------------------------------------- state
  const hipY = K.hip[1], thigh = K.hip[1] - K.knee, shin = K.knee - K.ankle, whole = thigh + shin, reach = whole * 0.999;
  /** What the outside world steers. The rig reads it and owns the rest. */
  const m = {
    x: 0, y: 0, z: 0, h: 0, v: 0,
    jog: 0, skip: 0, wave: 0, waveSide: 1, joy: 0,
    lookX: 0, lookY: 1.5, lookZ: 10, look: 0,          // where, and how much
  };
  const foot = [0, 1].map((i) => ({
    s: i ? -1 : 1, x: 0, z: 0, h: 0, air: false,
    fx: 0, fz: 0, fh: 0, pitch0: 0, t: 0,
    px: 0, pz: 0, py: 0, ph: 0, pitch: 0, toe: 0,      // what the leg was solved to
    gy: 0, tilt: 0,                                    // the ground under it, and how that slopes
  }));
  let phase = 0, standing = true, clock = Math.random() * 10, hipNow = hipY;
  let blinkIn = 1.5, blinkT = -1, dartIn = 1, dartX = 0, dartY = 0;
  let yawNow = 0, pitchNow = 0, waveNow = 0, waveT = 0, stepAmp = 0, lean = 0, jaw = 0.1, swingA = 0, swingV = 0, bounceNow = 0;

  /** Where a foot rests under a body at (x, z) facing h. */
  const restX = (f, x, h) => x + Math.cos(h) * G.side * f.s;
  const restZ = (f, z, h) => z - Math.sin(h) * G.side * f.s;

  /** Sand is not level: how high it is under this foot, and which way it leans. */
  function tread(f) {
    f.gy = ground(f.x, f.z);
    const s = Math.sin(f.h) * 0.11, c = Math.cos(f.h) * 0.11;
    f.tilt = Math.atan2(ground(f.x + s, f.z + c) - ground(f.x - s, f.z - c), 0.22);
  }

  /** Puts them down somewhere new, standing still. */
  function place(x, z, h) {
    m.x = x; m.y = ground(x, z); m.z = z; m.h = h; m.v = 0;
    m.jog = m.skip = m.wave = m.joy = m.look = 0;
    for (const f of foot) { f.x = restX(f, x, h); f.z = restZ(f, z, h); f.h = h; f.air = false; f.pitch = f.toe = 0; tread(f); }
    phase = 0; standing = true; hipNow = hipY; yawNow = pitchNow = waveNow = waveT = stepAmp = lean = bounceNow = 0;
    swingA = swingV = 0;
  }

  // ------------------------------------------------------------------- steps
  function walkFeet(dt) {
    const v = m.v;
    const sinH = Math.sin(m.h), cosH = Math.cos(m.h);
    const duty = mix(mix(0.62, 0.36, m.jog), 0.42, m.skip * (1 - m.jog));
    let off = 0;
    for (const f of foot) {
      const e = Math.hypot(restX(f, m.x, m.h) - f.x, restZ(f, m.z, m.h) - f.z) + 0.16 * Math.abs(wrapPi(m.h + G.toeOut * f.s - f.h));
      if (e > off) off = e;
    }
    const resting = v < 0.05 && !foot[0].air && !foot[1].air && off < (standing ? 0.055 : 0.030);
    if (resting) { standing = true; return duty; }
    if (standing) {
      // Set off on whichever foot has further to go.
      const e0 = Math.hypot(restX(foot[0], m.x, m.h) - foot[0].x, restZ(foot[0], m.z, m.h) - foot[0].z);
      const e1 = Math.hypot(restX(foot[1], m.x, m.h) - foot[1].x, restZ(foot[1], m.z, m.h) - foot[1].z);
      phase = e0 >= e1 ? duty : duty + 0.5;
      standing = false;
    }
    const cyc = Math.max(G.cyc0 + G.cyc1 * v, v < 0.4 ? 1.25 : 0) * (1 - 0.14 * m.skip);
    phase += cyc * dt;
    phase -= Math.floor(phase);
    for (let i = 0; i < 2; i++) {
      const f = foot[i];
      let p = phase + i * 0.5;
      p -= Math.floor(p);
      const swinging = p >= duty;
      const s = swinging ? (p - duty) / (1 - duty) : 1;
      // It must land where the body will be half a stance later than it is when
      // the foot comes down, so that the step is spent evenly under the hips.
      const left = ((1 - s) * (1 - duty)) / cyc + (duty * 0.46) / cyc;
      const tx = restX(f, m.x + sinH * v * left, m.h), tz = restZ(f, m.z + cosH * v * left, m.h), th = m.h + G.toeOut * f.s;
      if (swinging && !f.air) { f.air = true; f.fx = f.x; f.fz = f.z; f.fh = f.h; f.pitch0 = f.pitch; }
      if (!swinging && f.air) { f.air = false; f.x = tx; f.z = tz; f.h = th; }
      const k = clamp01(v / 1.2);
      if (swinging) {
        const e = s * s * (3 - 2 * s);
        f.x = f.fx + (tx - f.fx) * e; f.z = f.fz + (tz - f.fz) * e; f.h = f.fh + wrapPi(th - f.fh) * e;
        f.t = s;
        const strike = -0.30 * k * (1 - 0.75 * m.jog) * (1 - m.skip);
        f.pitch = f.pitch0 * (1 - ss(0, 0.62, s)) + strike * ss(0.45, 1, s);
        f.toe = -f.pitch0 * 0.7 * (1 - ss(0, 0.35, s));
        const far = Math.hypot(tx - f.fx, tz - f.fz);
        const lift = G.lift * mix(0.7, 1, k) * ss(0, 0.12, far) + 0.010 + 0.155 * m.jog + 0.10 * m.skip;
        f.py = lift * Math.sin(Math.PI * Math.pow(s, 0.85));
      } else {
        const q = p / duty;
        const strike = -0.30 * k * (1 - 0.75 * m.jog) * (1 - m.skip);
        // Heel down, whole foot, then up onto the toes and away.
        f.pitch = strike * (1 - ss(0, 0.16, q)) + 0.86 * k * Math.pow(ss(mix(0.52, 0.38, m.jog), 1.02, q), 1.25);
        f.toe = -Math.max(0, f.pitch) * 0.92;
        f.py = 0;
      }
    }
    return duty;
  }

  /** Where the ankle is when this foot is pitched about its heel or its ball. */
  function ankleOf(f, out) {
    const c = Math.cos(f.pitch), s = Math.sin(f.pitch), a = K.ankle;
    let y, z;
    if (f.pitch >= 0) { y = a * c + K.ball * s; z = K.ball + a * s - K.ball * c; } else { y = a * c - K.heel * s; z = -K.heel + a * s + K.heel * c; }
    // The sole lies along the slope, so the heel and the ball it turns on do too.
    if (f.tilt !== 0) { const ct = Math.cos(f.tilt), st = Math.sin(f.tilt), flat = z; z = flat * ct - y * st; y = y * ct + flat * st; }
    // Into the space of the body: it stands at (x, z) facing h.
    const dx = f.x + Math.sin(f.h) * z - m.x, dz = f.z + Math.cos(f.h) * z - m.z;
    const ch = Math.cos(m.h), sh = Math.sin(m.h);
    return out.set(dx * ch - dz * sh, y + f.py + f.gy - m.y, dx * sh + dz * ch);
  }

  const _ank = [new THREE.Vector3(), new THREE.Vector3()];

  function solveLeg(i) {
    const f = foot[i], L = i ? 'R' : 'L';
    const pel = bone.pelvis;
    // Into the pelvis, where the hip joint does not move.
    _inv.copy(pel.quaternion).invert();
    _v.copy(_ank[i]).sub(pel.position).applyQuaternion(_inv);
    _v.x -= K.hip[0] * f.s;
    const d = clamp(_v.length(), Math.abs(thigh - shin) + 0.02, reach);
    // The knee points between the way the hips face and the way the foot does.
    const turn = wrapPi(f.h - m.h) * 0.6 + 0.04 * f.s;
    _z.set(Math.sin(turn), 0, Math.cos(turn)).applyQuaternion(_inv);
    const cosA = clamp((thigh * thigh + d * d - shin * shin) / (2 * thigh * d), -1, 1);
    const cosK = clamp((thigh * thigh + shin * shin - d * d) / (2 * thigh * shin), -1, 1);
    _y.copy(_v).normalize().negate();
    _z.addScaledVector(_y, -_z.dot(_y)).normalize();
    _x.crossVectors(_y, _z);
    // Straight at the ankle first, then swung forward by the angle at the hip.
    const th = bone['thigh' + L];
    th.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    _q.setFromAxisAngle(X, -Math.acos(cosA)); th.quaternion.multiply(_q);
    const sn = bone['shin' + L];
    sn.quaternion.setFromAxisAngle(X, Math.PI - Math.acos(cosK));
    // And the shoe goes where the ground says, whatever the leg above it does.
    _foot.setFromEuler(_e.set(f.pitch - f.tilt, wrapPi(f.h - m.h), 0));
    _q.copy(pel.quaternion).multiply(th.quaternion).multiply(sn.quaternion).invert();
    bone['foot' + L].quaternion.copy(_q.multiply(_foot));
    bone['toe' + L].quaternion.setFromAxisAngle(X, f.toe);
  }

  // -------------------------------------------------------------- upper body
  function poseArm(i, swing, breathe) {
    const s = i ? -1 : 1, L = i ? 'R' : 'L';
    const waving = m.waveSide === s ? waveNow : 0;
    const arm = bone['arm' + L], fore = bone['fore' + L], hand = bone['hand' + L];
    // Hanging and swinging.
    const out = G.armOut + 0.05 * m.jog + 0.10 * m.skip;
    const a = swing * mix(1, 1.15, m.jog) + 0.05;
    _d.set(s * Math.sin(out), -Math.cos(out) * Math.cos(a), Math.sin(a));
    _b.set(-s * 0.16, 0, 1);
    aimArm(_q, s, _d, _b);
    let flex = 0.30 + 0.22 * Math.max(0, swing) * (stepAmp + 0.2) + 1.18 * m.jog + 0.30 * m.skip + breathe * 0.02;
    let bendHand = 0.06, curl = 0.42 + 0.35 * m.jog, tipCurl = 0.52 + 0.4 * m.jog, twistHand = 0;
    if (waving > 0.001) {
      const w = Math.sin(waveT * TAU);
      if (kid) {
        // As high as it goes without going through his hair, and the whole arm shakes.
        _d.set(s * (1.14 + 0.12 * w), 1.0, 0.16);
        _b.set(-s * 0.4, 1, 0.1);
        flex = mix(flex, 0.31 - 0.27 * w, waving);
        twistHand = 0.34 * w;
      } else {
        // Out and up, elbow leading, the forearm sweeping a broad arc.
        _d.set(s * 0.90, 0.50 + 0.10 * w, 0.22);
        _b.set(-s * 0.10, 1, 0.12);
        flex = mix(flex, 0.98 - 0.46 * w, waving);
        twistHand = -0.20 * Math.sin(waveT * TAU - 0.7);
      }
      aimArm(_q2, s, _d, _b);
      _q.slerp(_q2, ss(0, 1, waving));
      curl = mix(curl, 0.02, waving); tipCurl = mix(tipCurl, 0.06, waving); bendHand = mix(bendHand, -0.12, waving);
    }
    arm.quaternion.copy(_q);
    // The hinges are square to the arm as it was modelled, not to the world.
    _x.set(Math.cos(ARM_BIND), s * Math.sin(ARM_BIND), 0);
    fore.quaternion.setFromAxisAngle(_x, -flex);
    // A wave is in the wrist as well: the hand trails the arm that carries it.
    _z.set(0, 0, 1);
    hand.quaternion.setFromAxisAngle(_x, twistHand * waving).multiply(_q2.setFromAxisAngle(_z, -s * bendHand));
    bone['fing' + L].quaternion.setFromAxisAngle(_z, -s * curl);
    bone['tip' + L].quaternion.setFromAxisAngle(_z, -s * tipCurl);
    // The shoulder shrugs up to let the arm over.
    bone['clav' + L].quaternion.setFromAxisAngle(_z, s * (0.05 * breathe * 0.2 + waving * (kid ? 0.42 : 0.24)));
  }

  function update(dt) {
    clock += dt;
    const breathe = Math.sin(clock * 1.7);
    waveNow = damp(waveNow, m.wave, 7.5, dt);
    if (waveNow < 0.002 && m.wave === 0) waveNow = 0;
    waveT += dt * (kid ? 2.5 : 1.45) * (waveNow > 0.25 ? 1 : 0.2);
    stepAmp = damp(stepAmp, standing ? 0 : clamp01(m.v / 1.25), 8, dt);
    lean = damp(lean, 0.018 * stepAmp + 0.13 * m.jog + 0.05 * m.skip, 5, dt);

    const duty = walkFeet(dt);
    m.y = damp(m.y, ground(m.x, m.z), 14, dt);
    tread(foot[0]); tread(foot[1]);
    const cos1 = Math.cos(phase * TAU), sin1 = Math.sin(phase * TAU);
    const cosLate = Math.cos(phase * TAU - 0.35);

    // The kid cannot wave and stand still at the same time.
    const wantB = G.bounce * m.joy;
    bounceNow = damp(bounceNow, wantB, 7, dt);
    const beat = clock * 2.15, hopT = beat - Math.floor(beat);
    const up = bounceNow > 0.004 ? bounceNow * Math.max(0, Math.sin(hopT * TAU)) : 0;
    const squash = bounceNow > 0.004 ? 0.55 * bounceNow * Math.max(0, -Math.sin(hopT * TAU)) : 0;
    if (standing) for (const f of foot) { f.py = up; f.pitch = up > 0 ? 0.55 * up / G.bounce : 0; f.toe = 0; }

    // ------------------------------------------------------------- the hips
    const pel = bone.pelvis;
    for (let i = 0; i < 2; i++) ankleOf(foot[i], _ank[i]);
    const flightMid = (duty + 0.5) * 0.5;
    const flight = duty < 0.5 && !standing ? G.hop * (m.jog + m.skip) * stepAmp * Math.cos((phase - flightMid) * 2 * TAU) : 0;
    let want = hipY - 0.001 - 0.022 * m.jog - squash + up + flight - 0.009 * stepAmp;
    // Knees soft on the move, all but straight standing still. Any less and he waits
    // in a crouch, which from the side is all you see.
    const stretch = whole * whole * mix(0.9976, 0.988, stepAmp);
    pel.rotation.set(lean * 0.35, -0.085 * cos1 * stepAmp - 0.06 * m.jog * cos1, 0.040 * sin1 * stepAmp + (standing ? 0.012 * Math.sin(clock * 0.5) : 0));
    pel.position.x = G.sway * sin1 * stepAmp + (standing ? 0.006 * Math.sin(clock * 0.5) : 0);
    pel.position.z = 0.012 * m.jog;
    // Never higher than the straighter leg can reach the ground from. This is
    // where the rise and fall of a walk comes from: nobody animated it.
    for (let i = 0; i < 2; i++) {
      const f = foot[i];
      if (f.air) continue;
      _v.set(K.hip[0] * f.s, 0, 0).applyQuaternion(pel.quaternion);
      const dx = _ank[i].x - pel.position.x - _v.x, dz = _ank[i].z - pel.position.z - _v.z;
      const top = _ank[i].y - _v.y + Math.sqrt(Math.max(0.01, stretch - dx * dx - dz * dz));
      if (top < want) want = top;
    }
    hipNow = want < hipNow ? damp(hipNow, want, 45, dt) : damp(hipNow, want, bounceNow > 0.004 ? 60 : 22, dt);
    pel.position.y = hipNow;
    solveLeg(0);
    solveLeg(1);

    // ------------------------------------------------------------ the trunk
    const twist = 0.095 * cosLate * stepAmp + 0.10 * m.jog * cosLate;
    bone.spine.rotation.set(lean * 0.65 + 0.006 * breathe, twist * 0.6, -0.030 * sin1 * stepAmp);
    const toArm = waveNow * -m.waveSide;
    bone.chest.rotation.set(-0.010 * breathe - 0.03 * waveNow, twist, -0.022 * sin1 * stepAmp + toArm * (kid ? 0.10 : 0.06));
    const swing = G.armSwing * stepAmp;
    poseArm(0, -cosLate * swing, breathe);
    poseArm(1, cosLate * swing, breathe);

    // ------------------------------------------------------------- the head
    const hx = m.lookX - m.x, hz = m.lookZ - m.z;
    const yawTo = wrapPi(Math.atan2(hx, hz) - m.h), pitchTo = -Math.atan2(m.lookY - m.y - K.eye[1], Math.hypot(hx, hz) + 0.05);
    // Past what a neck can do, they look as far round as it goes and no further.
    const yawAim = Math.abs(yawTo) > 2.4 ? 0 : clamp(yawTo, -1.05, 1.05);
    const idleYaw = standing ? 0 : 0.03 * Math.sin(clock * 0.9);
    yawNow = damp(yawNow, mix(idleYaw, yawAim, m.look), 5.5, dt);
    pitchNow = damp(pitchNow, mix(0.02, clamp(pitchTo, -0.55, 0.45), m.look), 5.5, dt);
    const headYaw = yawNow * 0.86 - twist * 1.2;
    bone.neck.rotation.set(pitchNow * 0.35 - lean * 0.45, headYaw * 0.35, 0);
    bone.head.rotation.set(pitchNow * 0.5 - lean * 0.45 + 0.012 * Math.cos(phase * 2 * TAU) * stepAmp, headYaw * 0.65,
      0.055 * m.waveSide * waveNow * Math.sin(clock * 2.1) + 0.05 * m.waveSide * waveNow - 0.35 * bone.chest.rotation.z);

    // The eyes get there first and are never perfectly still.
    dartIn -= dt;
    if (dartIn <= 0) { dartIn = 0.7 + Math.random() * 1.8; dartX = (Math.random() - 0.5) * 0.16; dartY = (Math.random() - 0.5) * 0.08; }
    const still = 1 - 0.75 * waveNow;
    const ex = clamp((mix(0, yawAim, m.look) - yawNow) + 0.14 * yawNow + dartX * still, -0.42, 0.42);
    const ey = clamp((mix(0.02, pitchTo, m.look) - pitchNow * 0.85) + dartY * still, -0.24, 0.24);
    bone.eyeL.rotation.set(ey, ex, 0);
    bone.eyeR.rotation.set(ey, ex, 0);

    blinkIn -= dt;
    if (blinkIn <= 0 && blinkT < 0) { blinkT = 0; blinkIn = 1.8 + Math.random() * 3.4; }
    let shut = 0;
    if (blinkT >= 0) { blinkT += dt; shut = blinkT < 0.07 ? blinkT / 0.07 : 1 - (blinkT - 0.07) / 0.13; if (blinkT > 0.20) { blinkT = -1; shut = 0; } }
    // Smiling pushes the lids together; looking down brings them down.
    bone.lids.rotation.x = clamp01(shut) * 0.92 + 0.07 * waveNow + 0.55 * Math.max(0, ey);
    bone.brows.position.y = J.brows[1] - J.head[1] + (kid ? 0.0050 : 0.0040) * waveNow - 0.002 * clamp01(shut);
    jaw = damp(jaw, 0.02 + waveNow * (0.13 + 0.07 * Math.sin(clock * 9) * Math.sin(clock * 2.3)) + 0.05 * m.jog, 14, dt);
    bone.jaw.rotation.x = jaw;

    // -------------------------------------------------------- loose clothing
    // A damped spring shaken by the steps: the jacket's fronts, the belt's ends.
    const push = 0.10 * stepAmp * Math.sin(phase * 2 * TAU) + 0.16 * m.jog + 0.5 * (hipNow - want) + up * 1.6;
    swingV += ((push - swingA) * 130 - swingV * 9) * Math.min(dt, 0.02);
    swingA = clamp(swingA + swingV * Math.min(dt, 0.02), -0.12, 0.6);
    bone.swingL.rotation.set(-swingA * (kid ? 1.6 : 0.8), 0, 0.05 * sin1 * stepAmp + (kid ? 0.6 : 0.35) * swingA);
    bone.swingR.rotation.set(-swingA * (kid ? 1.4 : 0.8), 0, 0.05 * sin1 * stepAmp - (kid ? 0.5 : 0.35) * swingA);

    mesh.position.set(m.x, m.y, m.z);
    mesh.rotation.y = m.h;
  }

  return {
    kind, mesh, m, foot, bone, height: K.height, place, update,
    /** True while either foot is off its mark or the body is moving. */
    get busy() { return !standing; },
    get waving() { return waveNow; },
    triangles: data.count / 3, shadowTriangles: data.shadeCount / 3,
  };
}
