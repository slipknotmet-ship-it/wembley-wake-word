import * as THREE from 'three';
import { BONES, bodyOf, madeOf } from './friendsBody.js';

/**
 * entities/friendsRig.js  -  how the three walkers move.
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
 * What the arms are doing besides - waving, pointing, talking, flying about over
 * a frightened head - is laid over that, each at its own strength, so that any of
 * them can start or stop halfway through any other.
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

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), ONE = new THREE.Quaternion();
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _b = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _inv = new THREE.Quaternion(), _foot = new THREE.Quaternion();
const _t = new THREE.Vector3(), _cp = new THREE.Vector3(), _cq = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

/** How each of them walks. Small legs take more steps to cover the same path. */
const GAIT = {
  grownup: { cyc0: 0.72, cyc1: 0.250, side: 0.086, toeOut: 0.19, ahead: 0.034, lift: 0.045, sway: 0.021, roll: 1, armOut: 0.17, armSwing: 0.40, hop: 0.030, bounce: 0.0, bend: 0.20 },
  // Feet nearly on one line, hips that go with them, arms that swing easily.
  redhead: { cyc0: 0.80, cyc1: 0.285, side: 0.056, toeOut: 0.13, ahead: -0.030, lift: 0.040, sway: 0.030, roll: 1.9, armOut: 0.13, armSwing: 0.46, hop: 0.030, bounce: 0.0, bend: 0.20 },
  kid: { cyc0: 0.92, cyc1: 0.420, side: 0.056, toeOut: 0.14, ahead: 0.018, lift: 0.045, sway: 0.014, roll: 1, armOut: 0.18, armSwing: 0.58, hop: 0.045, bounce: 0.060, bend: 0.22 },
};

/** Whose bone hangs off whose. Left and right are the same but for the letter. */
const PARENT = {
  spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', eye: 'head', clav: 'chest', arm: 'clav', shol: 'clav', fore: 'arm', elb: 'arm', twist: 'fore', hand: 'twist',
  thumb: 'hand', idx: 'hand', idy: 'idx', fing: 'hand', tip: 'fing', thigh: 'pelvis', hip: 'pelvis', shin: 'thigh', knee: 'thigh', foot: 'shin', toe: 'foot',
};
const SIDED = /^(.*)([LR])$/;
function parentOf(n, kind) {
  if (n === 'pelvis') return null;
  if (n.startsWith('swing')) return kind === 'kid' ? 'pelvis' : 'chest';
  const m = PARENT[n] ? null : SIDED.exec(n);
  const p = PARENT[m ? m[1] : n];
  return m && !BONES.includes(p) ? p + m[2] : p;
}

/**
 * Every limb is turned by saying which way it goes and which way it folds, and
 * that only means anything against how it lay when the body was made. A frame is
 * those two directions: y back up the limb, z the way it folds, x the hinge.
 */
function frame(out, dir, fold) {
  _y.copy(dir).normalize().negate();
  _z.copy(fold).addScaledVector(_y, -fold.dot(_y)).normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/** `ground(x, z)` is how high the ground is there: flat but for the dunes. */
export function createFriend(kind, material, ground = () => 0) {
  const M = madeOf(kind), body = bodyOf(kind), J = M.joints, G = GAIT[kind];
  const kid = kind === 'kid', long = kind === 'redhead';
  if (material[kind]) material = material[kind];
  const face = material.userData.face || new THREE.Vector4();
  const at = (n) => new THREE.Vector3().fromArray(J[n]), between = (a, b) => at(b).sub(at(a));
  const K = {
    hip: between('pelvis', 'thighL'), ankle: J.footL[1], toe: J.toeL[1], ball: M.ball, heel: M.heel, eye: M.eye, height: M.height,
    thigh: between('thighL', 'shinL').length(), shin: between('shinL', 'footL').length(), upper: between('armL', 'foreL').length(), fore: between('foreL', 'handL').length(),
  };

  // ---------------------------------------------------------------- the mesh
  // Somebody whose body never arrived still walks: there is just nobody to see.
  // (One point of nothing, with a normal: without one three would build another program.)
  const geo = body ? body.geometry : new THREE.BufferGeometry(), none = (name, A, n) => geo.setAttribute(name, new THREE.BufferAttribute(new A(n), n));
  if (!body) { none('position', Float32Array, 3); none('normal', Float32Array, 3); none('skinIndex', Uint8Array, 4); none('skinWeight', Uint8Array, 4); }
  const LEVELS = body ? body.levels : [0, 1, 2, 3].map(() => ({ start: 0, count: 0 }));
  // Several versions of the same body in one index. Which one depends on how many
  // real pixels tall he is, and the plainest is also what throws his shadow: at
  // five centimetres to a shadow texel nobody can count the fingers.
  let far = false, tall = 400, level = 1;
  const plain = body && body.detail > 0 ? 54 : 140;                // the oldest phones go over to it much sooner: there they may cost no more than the people before them did
  const rich = !!body && body.detail > 0.8;                        // a computer has triangles to spare, so there they keep their fingers and the folds of their clothes for longer
  const usual = () => { geo.setDrawRange(LEVELS[level].start, LEVELS[level].count); };
  function choose() {
    const was = level;
    if (rich) level = tall > (level === 0 ? 92 : 102) ? 0 : tall > (level < 2 ? 62 : 68) ? 1 : tall > (level < 3 ? 40 : 44) ? 2 : 3;
    else if (far) level = tall < (level === 3 ? plain + 8 : plain) ? 3 : 2; else level = tall > (level === 0 ? 190 : 210) ? 0 : 1;
    if (level !== was) usual();
  }
  usual();

  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = kind;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.onBeforeShadow = () => geo.setDrawRange(LEVELS[3].start, LEVELS[3].count);
  mesh.onAfterShadow = usual;
  // Given, not measured: three would otherwise skin every vertex on the CPU the
  // first time it asked whether this is on screen.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, K.height * 0.52, 0), K.height * 0.78);

  const bone = {};
  for (const n of BONES) {
    bone[n] = Object.assign(new THREE.Bone(), { name: n });
    // three.js works a bone's three angles out again every time its quaternion is
    // written, in case somebody asks. Here nobody does: a bone that is given angles
    // keeps them, and one that is given a quaternion is never asked for any. It was
    // a quarter of all the time these three took.
    bone[n].quaternion._onChange(() => {});
  }
  for (const n of BONES) {
    const parent = parentOf(n, kind);
    bone[n].position.copy(at(n));
    if (parent) bone[n].position.sub(at(parent));
    (parent ? bone[parent] : mesh).add(bone[n]);
  }
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(BONES.map((n) => bone[n])), new THREE.Matrix4());

  // How each limb lay when the body was made: a frame for every length of it, and
  // the hinges of the hand, all found from where the joints are.
  const side = [1, -1].map((s) => {
    const L = s > 0 ? 'L' : 'R', o = { s, L };
    for (const n of ['arm', 'shol', 'fore', 'elb', 'twist', 'hand', 'thumb', 'idx', 'idy', 'fing', 'tip', 'clav', 'thigh', 'hip', 'shin', 'knee', 'foot', 'toe']) o[n] = bone[n + L];
    const q = () => new THREE.Quaternion(), fwd = new THREE.Vector3(0, 0, 1);
    const up = between('arm' + L, 'fore' + L), lo = between('fore' + L, 'hand' + L);
    o.armBind = frame(q(), up, lo).invert();
    o.hinge = new THREE.Vector3().copy(_x);                        // of the elbow, as it was made
    o.flex0 = up.angleTo(lo);                                     // and how far it was bent already
    o.along = lo.clone().normalize();
    o.across = new THREE.Vector3().copy(_x).addScaledVector(o.along, -_x.dot(o.along)).normalize();
    // Fingers: the way they point, the way the palm faces, and the line they fold about.
    const d = between('fing' + L, 'tip' + L).normalize(), k = between('fing' + L, 'idx' + L);
    k.addScaledVector(d, -k.dot(d)).normalize();
    o.palm = new THREE.Vector3().crossVectors(k, d); if (o.palm.x * s > 0) o.palm.negate();
    o.curl = new THREE.Vector3().crossVectors(d, o.palm).normalize();
    // He was made with his thumb stuck out. This brings it in beside the palm, where a thumb lives.
    o.thumbIn = between('hand' + L, 'thumb' + L).normalize().cross(d).normalize();
    o.thumbTurn = o.along.clone().multiplyScalar(-s).addScaledVector(o.curl, 0.6).normalize();
    // The leg: the knee folds the other way, so its frame looks out of the front of it.
    const th = between('thigh' + L, 'shin' + L), sh = between('shin' + L, 'foot' + L);
    o.thighBind = frame(q(), th, fwd).invert();
    o.shinBind = frame(q(), sh, fwd).invert(); o.thighOut = o.thighBind.clone().invert();
    o.turn0 = Math.atan2(J['toe' + L][0] - J['foot' + L][0], J['toe' + L][2] - J['foot' + L][2]);
    o.footBind = q().setFromAxisAngle(Y, -o.turn0); o.toeHinge = new THREE.Vector3(Math.cos(o.turn0), 0, -Math.sin(o.turn0));
    return o;
  });

  // ------------------------------------------------------------------- state
  const thigh = K.thigh, shin = K.shin, whole = thigh + shin, reach = whole * 0.999, hipY = K.ankle + whole - K.hip.y;
  /** What the outside world steers. The rig reads it and owns the rest. */
  const m = {
    x: 0, y: 0, z: 0, h: 0, v: 0,
    jog: 0, skip: 0, balance: 0,
    wave: 0, waveSide: 1, both: 0, joy: 0,
    point: 0, pointX: 0, pointZ: 0, chat: 0, hips: 0,
    fright: 0, puff: 0,
    lookX: 0, lookY: 1.5, lookZ: 10, look: 0,          // where, and how much
  };
  const POSES = ['jog', 'skip', 'balance', 'wave', 'both', 'joy', 'point', 'chat', 'hips', 'fright', 'puff', 'look'];
  const foot = [0, 1].map((i) => ({
    s: i ? -1 : 1, x: 0, z: 0, h: 0, air: false,
    fx: 0, fz: 0, fh: 0, pitch0: 0, t: 0, p: 0,
    px: 0, pz: 0, py: 0, ph: 0, pitch: 0, toe: 0,      // what the leg was solved to
    gy: 0, tilt: 0,                                    // the ground under it, and how that slopes
  }));
  let phase = 0, standing = true, clock = Math.random() * 10, hipNow = hipY;
  let blinkIn = 1.5, blinkT = -1, dartIn = 1, dartX = 0, dartY = 0;
  let yawNow = 0, pitchNow = 0, turnNow = 0, behind = 1, waveNow = 0, waveT = 0, stepAmp = 0, lean = 0, jaw = 0, smile = 0, rest = 0, restV = 0, restTo = 1, restIn = 3, swingA = 0, swingV = 0, bounceNow = 0, hopT = -1;
  let fear = 0, puffNow = 0, pointNow = 0, chatNow = 0, hipsNow = 0, balNow = 0, bothNow = 0;
  let fallA = 0, fallV = 0, sideA = 0, sideV = 0, headWas = 0;                    // the long hair, on two springs

  /** Where a foot rests under a body at (x, z) facing h. Nobody waits with his toes in line, like a tin soldier: one foot is always a little in front. */
  const apart = () => G.side * (1 - 0.75 * balNow + 0.5 * puffNow), ahead = () => G.ahead * (1 - clamp01(m.v * 3)) * (1 - balNow);
  const restX = (f, x, h) => x + (Math.cos(h) * apart() + Math.sin(h) * ahead()) * f.s;
  const restZ = (f, z, h) => z - (Math.sin(h) * apart() - Math.cos(h) * ahead()) * f.s;

  /** Sand is not level: how high it is under this foot, and which way it leans. */
  function tread(f) {
    f.gy = ground(f.x, f.z);
    const s = Math.sin(f.h) * 0.11, c = Math.cos(f.h) * 0.11;
    f.tilt = Math.atan2(ground(f.x + s, f.z + c) - ground(f.x - s, f.z - c), 0.22);
  }

  /** Puts them down somewhere new, standing still. */
  function place(x, z, h) {
    m.x = x; m.y = ground(x, z); m.z = z; m.h = h; m.v = 0;
    for (const k of POSES) m[k] = 0;
    for (const f of foot) { f.x = restX(f, x, h); f.z = restZ(f, z, h); f.h = h + G.toeOut * f.s; f.air = false; f.pitch = f.toe = 0; tread(f); }
    phase = 0; standing = true; hipNow = hipY; yawNow = pitchNow = turnNow = waveNow = waveT = stepAmp = lean = bounceNow = 0;
    swingA = swingV = fallA = fallV = sideA = sideV = headWas = 0;
    fear = puffNow = pointNow = chatNow = hipsNow = balNow = bothNow = 0; hopT = -1;
  }

  // ------------------------------------------------------------------- steps
  function walkFeet(dt) {
    const v = m.v;
    const sinH = Math.sin(m.h), cosH = Math.cos(m.h);
    const flatOut = m.jog * ss(4, 10, v);
    const cyc = Math.max(G.cyc0 + G.cyc1 * v, v < 0.4 ? 1.25 : 0) * (1 - 0.14 * m.skip) * (1 + 0.16 * fear * m.jog);
    let duty = mix(mix(0.62, 0.36, m.jog), 0.42, m.skip * (1 - m.jog)) - 0.10 * flatOut + 0.05 * balNow;
    // A foot is off the ground again before the leg has run out behind him,
    // which on short legs at a sprint is very soon, and braking is sooner than
    // the walk he is braking to would have it.
    if (v > 2) duty = Math.max(0.13, Math.min(duty, (mix(1.3, 0.74, ss(2, 3.4, v)) * (thigh + shin) * cyc) / v));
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
      // Legs going round so fast that a slow frame missed the ground altogether:
      // it was down, and it is up again.
      if (swinging && f.air && p < f.p) { f.fx = restX(f, m.x, m.h); f.fz = restZ(f, m.z, m.h); f.fh = th; f.pitch0 = 0.6; }
      f.p = p;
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
        const lift = G.lift * mix(0.7, 1, k) * ss(0, 0.12, far) + 0.010 + (0.155 * m.jog + 0.09 * flatOut) * (kid ? 0.8 : 1) + 0.10 * m.skip;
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

  /**
   * Where the ankle is when this foot is pitched about its heel or about the joint
   * of its toes: as the heel comes up the toes stay flat, and that joint is the one
   * thing in the whole leg that does not move.
   */
  function ankleOf(f, out) {
    const c = Math.cos(f.pitch), s = Math.sin(f.pitch), a = K.ankle;
    let y, z;
    if (f.pitch >= 0) { y = K.toe + (a - K.toe) * c + K.ball * s; z = K.ball + (a - K.toe) * s - K.ball * c; } else { y = a * c - K.heel * s; z = -K.heel + a * s + K.heel * c; }
    // The sole lies along the slope, so the heel and the ball it turns on do too.
    if (f.tilt !== 0) { const ct = Math.cos(f.tilt), st = Math.sin(f.tilt), flat = z; z = flat * ct - y * st; y = y * ct + flat * st; }
    // Into the space of the body: it stands at (x, z) facing h.
    const dx = f.x + Math.sin(f.h) * z - m.x, dz = f.z + Math.cos(f.h) * z - m.z;
    const ch = Math.cos(m.h), sh = Math.sin(m.h);
    return out.set(dx * ch - dz * sh, y + f.py + f.gy - m.y, dx * sh + dz * ch);
  }

  const _ank = [new THREE.Vector3(), new THREE.Vector3()];

  function solveLeg(i) {
    const f = foot[i], o = side[i], pel = bone.pelvis;
    // Into the pelvis, where the hip joint does not move.
    _inv.copy(pel.quaternion).invert();
    _v.copy(_ank[i]).sub(pel.position).applyQuaternion(_inv);
    _v.x -= K.hip.x * f.s; _v.y -= K.hip.y; _v.z -= K.hip.z;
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
    _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)).multiply(_q2.setFromAxisAngle(X, -Math.acos(cosA)));
    o.thigh.quaternion.copy(_q).multiply(o.thighBind);
    o.shin.quaternion.copy(o.thighOut).multiply(_q2.setFromAxisAngle(X, Math.PI - Math.acos(cosK))).multiply(o.shinBind);
    // A hip and a knee have some cloth that goes half the way with each side.
    o.hip.quaternion.copy(ONE).slerp(o.thigh.quaternion, 0.5);
    o.knee.quaternion.copy(ONE).slerp(o.shin.quaternion, 0.5);
    // And the shoe goes where the ground says, whatever the leg above it does.
    _foot.setFromEuler(_e.set(f.pitch - f.tilt, wrapPi(f.h - m.h), 0)).multiply(o.footBind);
    _q.copy(pel.quaternion).multiply(o.thigh.quaternion).multiply(o.shin.quaternion).invert();
    o.foot.quaternion.copy(_q.multiply(_foot));
    o.toe.quaternion.setFromAxisAngle(o.toeHinge, f.toe);
  }

  // -------------------------------------------------------------- upper body
  const shoulderX = J.armL[0], shoulderY = J.armL[1] - J.chest[1], shoulderZ = J.armL[2] - J.chest[2];
  const upper = K.upper, lower = K.fore + 0.052 * K.height;
  const spineUp = J.spine[1] - J.pelvis[1], spineZ = J.spine[2] - J.pelvis[2], chestUp = J.chest[1] - J.spine[1], chestZ = J.chest[2] - J.spine[2];

  /** One pose of the arm over another: the way it goes, the way it folds, how much. */
  const scale = K.height / 1.75, _kneeOff = ['L', 'R'].map((L) => between('thigh' + L, 'shin' + L));
  let flex = 0, curl = 0, tipCurl = 0, bendHand = 0, twistHand = 0, turnHand = 0, finger = 0;
  function over(s, k, f) { frame(_q2, _d, _b); _q.slerp(_q2, k); flex = mix(flex, f, k); }
  function open(k, c, t, h, w) { curl = mix(curl, c, k); tipCurl = mix(tipCurl, t, k); bendHand = mix(bendHand, h, k); twistHand = mix(twistHand, w, k); finger = curl; }
  /** The palm to a place, given in the space of the body; the elbow keeps away from (x, y, z). */
  function reachTo(s, k, x, y, z, fx, fy, fz) {
    _inv.copy(_cq).invert();
    _t.set(x, y, z).sub(_cp).applyQuaternion(_inv);
    _t.x -= shoulderX * s; _t.y -= shoulderY; _t.z -= shoulderZ;
    const d = clamp(_t.length(), 0.12, (upper + lower) * 0.995);
    _t.normalize(); _b.set(fx, fy, fz); _b.addScaledVector(_t, -_b.dot(_t)).normalize();
    const A = Math.acos(clamp((upper * upper + d * d - lower * lower) / (2 * upper * d), -1, 1));
    const E = Math.acos(clamp((upper * upper + lower * lower - d * d) / (2 * upper * lower), -1, 1));
    _d.copy(_t).multiplyScalar(Math.cos(A)).addScaledVector(_b, -Math.sin(A));
    over(s, k, Math.PI - E);
  }

  function poseArm(i, swing, breathe) {
    const o = side[i], s = o.s;
    const mine = m.waveSide === s;
    // Two arms up is not one arm twice over: the second is lower, later and not so sure of itself.
    const second = mine ? 0 : bothNow, waving = waveNow * (mine ? 1 : 0.92 * bothNow);
    // Hanging and swinging.
    const out = G.armOut + 0.06 * m.jog + 0.10 * m.skip;
    const a = swing * mix(1, 1.25, m.jog) + 0.06;
    _d.set(s * Math.sin(out), -Math.cos(out) * Math.cos(a), Math.sin(a));
    _b.set(-s * (0.30 + 0.20 * m.jog), 0, 1);
    frame(_q, _d, _b);
    flex = G.bend + 0.26 * Math.max(0, swing) * (stepAmp + 0.2) + (1.20 + 0.35 * swing) * m.jog + 0.30 * m.skip + breathe * 0.015;
    // A hand with nothing to do is never flat: each finger a little more than the last.
    bendHand = 0.05 - 0.10 * swing * stepAmp; curl = 0.40 + 0.69 * m.jog; tipCurl = 0.50 + 0.62 * m.jog; finger = 0.24 + 0.71 * m.jog; twistHand = 0; turnHand = -0.12;
    let shrug = 0;
    if (balNow > 0.01) {
      // Along an edge only the kid can see, arms out like wings.
      const tip = 0.20 * Math.sin(clock * 2.3) * s;
      _d.set(s, 0.05 + tip, 0.10); _b.set(0, 1, 0.3);
      over(s, balNow, 0.16); open(balNow, 0.05, 0.05, -0.1, 0);
    }
    if (chatNow > 0.01) {
      // Talking with the hands: now one, now the other.
      const w = Math.sin(clock * 2.7 + i * 2.1) * Math.sin(clock * 0.9 + i * 1.7);
      _d.set(s * (0.30 + 0.10 * w), -1, 0.16 + 0.14 * w); _b.set(-s * 0.30, 0.3, 1);
      over(s, chatNow * (0.55 + 0.45 * ss(-0.3, 0.4, Math.sin(clock * 0.8 + i * Math.PI))), 1.35 + 0.42 * w); open(chatNow, 0.22, 0.26, -0.12, 0.2 * w); turnHand = mix(turnHand, -0.75, chatNow);
    }
    if (hipsNow > 0.01) {
      reachTo(s, hipsNow, s * (K.hip.x + 0.085 * scale), hipNow + 0.10 * scale, 0.045, s * -0.75, 0.15, 0.85);
      open(hipsNow, 0.5, 0.5, 0.5, 0);
      shrug += 0.10 * hipsNow;
    }
    if (pointNow > 0.01 && mine) {
      const to = clamp(wrapPi(Math.atan2(m.pointX - m.x, m.pointZ - m.z) - m.h) - turnNow, -1.5, 1.5);
      _d.set(Math.sin(to) + s * 0.10, 0.10 + 0.03 * Math.sin(clock * 5), Math.cos(to)); _b.set(0, 1, 0);
      over(s, ss(0, 1, pointNow), 0.10); open(pointNow, 1.15, 1.25, 0, 0); finger = mix(finger, 0.02, pointNow); turnHand = mix(turnHand, 0.9, pointNow);
      shrug += 0.16 * pointNow;
    }
    if (waving > 0.001) {
      const w = Math.sin((waveT - 0.16 * second) * TAU) * (1 - 0.35 * second), k = ss(0, 1, waving);
      if (kid) {
        // As high as it goes without going through his hair, and the whole arm shakes.
        _d.set(s * (0.86 + 0.16 * w), 1.0, 0.24); _b.set(-s * 0.4, 1, 0.1);
        over(s, k, 0.42 - 0.24 * w); open(waving, 0.05, 0.08, -0.12, 0.30 * w);
      } else if (long) {
        // The whole arm, straight up and over like a wiper, fingers trailing.
        _d.set(s * (0.90 + 0.14 * w), 0.42 + 0.10 * w - 0.46 * second, 0.36 + 0.16 * second); _b.set(-s * 0.30, 1, 0.15);
        over(s, k, 1.16 - 0.36 * w + 0.42 * second); open(waving, 0.10, 0.14, -0.08, -0.34 * Math.cos(waveT * TAU));
      } else {
        // Out and up, elbow leading, the forearm sweeping a broad arc.
        _d.set(s * 0.90, 0.08 + 0.08 * w, 0.40); _b.set(-s * 0.06, 1, 0.10);
        over(s, k, 1.46 - 0.42 * w); open(waving, 0.06, 0.10, -0.10, -0.24 * Math.sin(waveT * TAU - 0.7));
      }
      shrug += waving * (kid ? 0.40 : long ? 0.26 : 0.16);
    }
    if (puffNow > 0.01) {
      // Hands on knees: a palm's width up the thigh, resting ON it. The knee is wherever the leg has just put it.
      const pel = bone.pelvis;
      _x.copy(_kneeOff[i]); _x.y += 0.066 * scale; _x.z += 0.094 * scale; _x.applyQuaternion(o.thigh.quaternion); _x.x += K.hip.x * s; _x.y += K.hip.y; _x.z += K.hip.z; _x.applyQuaternion(pel.quaternion).add(pel.position);
      reachTo(s, ss(0, 1, puffNow), _x.x + s * 0.010, _x.y, _x.z, -s * 0.75, 0.1, 1);
      open(puffNow, 0.34, 0.34, 0.22, 0); turnHand = mix(turnHand, 0.75, puffNow);
    }
    if (fear > 0.01) {
      // Running for it he pumps his arms like anybody in a hurry; then it all gets
      // too much and up they go. The kid's hardly come down.
      const w = Math.sin(clock * 13 + i * 2.2), u = Math.sin(clock * 9 + i * 1.1);
      const up = Math.max(1 - m.jog, kid ? 0.75 + 0.25 * ss(-0.3, 0.3, Math.sin(clock * 1.7)) : ss(0.25, 0.75, Math.sin(clock * (long ? 1.5 : 1.2) + (long ? 1.1 : 0) + i * 0.35)));
      _d.set(s * ((kid ? 0.72 : 0.80) + 0.18 * w), 1.0, 0.22 + 0.22 * u); _b.set(-s * 0.5, 0.6, 0.5 + 0.4 * u);
      over(s, ss(0, 0.8, fear) * up, 0.62 + 0.30 * u); open(fear * up, 0.06, 0.10, -0.15, 0.35 * w);
      shrug += (0.12 + 0.26 * up) * fear;
    }
    o.arm.quaternion.copy(_q).multiply(o.armBind);
    o.fore.quaternion.setFromAxisAngle(o.hinge, o.flex0 - flex);
    // Shoulder and elbow: cloth that goes half the way with each side of the joint.
    o.shol.quaternion.copy(ONE).slerp(o.arm.quaternion, 0.5);
    o.elb.quaternion.copy(ONE).slerp(o.fore.quaternion, 0.5);
    // Turning a palm over is done by the whole forearm, half of it before the wrist.
    o.twist.quaternion.setFromAxisAngle(o.along, s * turnHand * 0.5);
    // A wave is in the wrist as well: the hand trails the arm that carries it.
    o.hand.quaternion.copy(o.twist.quaternion).multiply(_q2.setFromAxisAngle(o.across, twistHand)).multiply(_q2.setFromAxisAngle(o.curl, bendHand));
    o.fing.quaternion.setFromAxisAngle(o.curl, curl); o.tip.quaternion.setFromAxisAngle(o.curl, tipCurl);
    o.idx.quaternion.setFromAxisAngle(o.curl, finger); o.idy.quaternion.setFromAxisAngle(o.curl, finger * 1.2);
    o.thumb.quaternion.setFromAxisAngle(o.thumbIn, 0.14 + 0.34 * ss(0.05, 0.4, curl)).multiply(_q2.setFromAxisAngle(o.thumbTurn, 0.10 + 0.24 * curl));
    // The shoulder shrugs up to let the arm over.
    o.clav.quaternion.setFromAxisAngle(Z, s * (0.012 * breathe + Math.min(0.42, shrug)));
  }

  function update(dt) {
    clock += dt;
    const breathe = Math.sin(clock * 1.7);
    fear = damp(fear, m.fright, m.fright > fear ? 16 : 6, dt); if (fear < 0.004 && m.fright === 0) fear = 0;
    puffNow = damp(puffNow, m.puff, 4.5, dt); if (puffNow < 0.004 && m.puff === 0) puffNow = 0;
    pointNow = damp(pointNow, m.point, 7, dt); chatNow = damp(chatNow, m.chat, 5, dt); hipsNow = damp(hipsNow, m.hips, 5, dt); balNow = damp(balNow, m.balance, 5, dt);
    waveNow = damp(waveNow, m.wave, 7.5, dt); bothNow = damp(bothNow, m.both, 7.5, dt);
    if (waveNow < 0.002 && m.wave === 0) waveNow = 0;
    waveT += dt * (kid ? 2.5 : long ? 1.25 : 1.45) * (waveNow > 0.25 ? 1 : 0.2);
    stepAmp = damp(stepAmp, standing ? 0 : clamp01(m.v / 1.25), 8, dt);
    const flatOut = m.jog * ss(4, 10, m.v);
    lean = damp(lean, 0.018 * stepAmp + (0.21 - 0.08 * fear) * m.jog + 0.05 * m.skip + 0.13 * fear * flatOut, 5, dt);
    // Nobody stands on both feet alike for long: the weight goes over onto one, the
    // other knee gives, and after a while it goes back.
    restIn -= dt;
    if (restIn <= 0) { restIn = 3 + Math.random() * 6; restTo = Math.random() < 0.25 ? 0 : -Math.sign(restTo || 1) * (0.6 + 0.4 * Math.random()); }
    restV += ((restTo * (standing ? 1 : 0) * (1 - fear) * (1 - puffNow) * (1 - balNow) - rest) * 9 - restV * 5) * Math.min(dt, 0.03); rest += restV * Math.min(dt, 0.03);

    const duty = walkFeet(dt);
    m.y = damp(m.y, ground(m.x, m.z), 14, dt);
    tread(foot[0]); tread(foot[1]);
    const cos1 = Math.cos(phase * TAU), sin1 = Math.sin(phase * TAU);
    const cosLate = Math.cos(phase * TAU - 0.35);

    // The kid cannot wave and stand still at the same time.
    const wantB = G.bounce * m.joy;
    bounceNow = damp(bounceNow, wantB, 7, dt);
    const beat = clock * 2.15, inBeat = beat - Math.floor(beat);
    let up = bounceNow > 0.004 ? bounceNow * Math.max(0, Math.sin(inBeat * TAU)) : 0;
    let squash = bounceNow > 0.004 ? 0.55 * bounceNow * Math.max(0, -Math.sin(inBeat * TAU)) : 0;
    // And nobody can have a fright without leaving the ground.
    if (hopT >= 0) {
      hopT += dt;
      if (hopT < 0.36) up = Math.max(up, (kid ? 0.17 : 0.13) * Math.sin(Math.PI * hopT / 0.36)); else if (hopT < 0.50) squash = Math.max(squash, 0.05 * Math.sin(Math.PI * (hopT - 0.36) / 0.14)); else hopT = -1;
    }
    if (standing) for (const f of foot) { f.py = 0; f.pitch = f.toe = 0; }
    if (up > 0) for (const f of foot) { f.py += up; if (standing) f.pitch = 0.55 * Math.min(1, up / 0.075); }

    // ------------------------------------------------------------- the hips
    const pel = bone.pelvis;
    for (let i = 0; i < 2; i++) ankleOf(foot[i], _ank[i]);
    const flightMid = (duty + 0.5) * 0.5;
    const flight = duty < 0.5 && !standing ? G.hop * (m.jog + m.skip) * stepAmp * Math.cos((phase - flightMid) * 2 * TAU) : 0;
    const hipSway = long ? waveNow * Math.sin(clock * 3.9) : 0, scale = K.height / 1.75;
    let want = hipY - 0.001 - 0.022 * m.jog - squash + up + flight - 0.009 * stepAmp - (kid ? 0.060 : 0.105) * puffNow - 0.010 * scale * Math.abs(rest);
    // Knees soft on the move, all but straight standing still. Any less and he waits
    // in a crouch, which from the side is all you see.
    const stretch = whole * whole * mix(0.9990, 0.986, stepAmp);
    
    pel.rotation.set(lean * 0.35 + 0.34 * puffNow, -0.085 * cos1 * stepAmp * (long ? 1.35 : 1) - 0.06 * m.jog * cos1, (0.040 * sin1 * stepAmp) * mix(G.roll, 1, m.jog) + 0.070 * rest * (long ? 1.25 : 1) + 0.05 * hipSway);
    pel.position.x = G.sway * sin1 * stepAmp + 0.038 * scale * rest + 0.028 * hipSway;
    pel.position.z = 0.012 * m.jog - (kid ? 0.055 : 0.105) * puffNow;
    // Never higher than the straighter leg can reach the ground from. This is
    // where the rise and fall of a walk comes from: nobody animated it.
    for (let i = 0; i < 2; i++) {
      const f = foot[i];
      if (f.air) continue;
      _v.set(K.hip.x * f.s, K.hip.y, K.hip.z).applyQuaternion(pel.quaternion);
      const dx = _ank[i].x - pel.position.x - _v.x, dz = _ank[i].z - pel.position.z - _v.z;
      // The leg that is only keeping him company may bend as it likes; the other may not.
      const top = _ank[i].y - _v.y + Math.sqrt(Math.max(0.01, stretch - dx * dx - dz * dz));
      if (top < want) want = top;
    }
    hipNow = want < hipNow ? damp(hipNow, want, 45, dt) : damp(hipNow, want, bounceNow > 0.004 || hopT >= 0 ? 60 : 22, dt);
    pel.position.y = hipNow;
    solveLeg(0);
    solveLeg(1);

    // ---------------------------------------------------- which way to look
    const hx = m.lookX - m.x, hz = m.lookZ - m.z;
    let yawTo = wrapPi(Math.atan2(hx, hz) - m.h);
    const pitchTo = -Math.atan2(m.lookY - m.y - K.eye[1], Math.hypot(hx, hz) + 0.05);
    // Dead behind, either shoulder will do - but not one and then the other.
    if (Math.abs(yawTo) < 2.5) behind = yawTo < 0 ? -1 : 1; else if (yawTo * behind < 0) yawTo += TAU * behind;
    // Past what a neck can do the shoulders come round too: a little to look at
    // somebody, and as far as they go to see what is catching up.
    const most = 1.05 + 0.12 * fear, aside = clamp(yawTo, -most, most);
    const yawAim = Math.abs(yawTo) > 2.4 && m.fright === 0 ? 0 : aside;
    const roundTo = yawAim === 0 && aside !== 0 ? 0 : clamp(yawTo - aside, -mix(0.34, 0.80, fear), mix(0.34, 0.80, fear));
    turnNow = damp(turnNow, roundTo * m.look, 6, dt);

    // ------------------------------------------------------------ the trunk
    const twist = 0.095 * cosLate * stepAmp + 0.10 * m.jog * cosLate;
    const pant = puffNow * Math.sin(clock * 9.2);
    bone.spine.rotation.set(lean * 0.65 + 0.006 * breathe + 0.40 * puffNow - 0.03 * fear * (1 - m.jog), twist * 0.6 + turnNow * 0.45, -0.030 * sin1 * stepAmp * (long ? 1.5 : 1) - 0.056 * rest * (long ? 1.25 : 1) - 0.05 * hipSway);
    const toArm = waveNow * -m.waveSide * (1 - bothNow);
    bone.chest.rotation.set(-0.014 * breathe - 0.03 * waveNow + 0.30 * puffNow + 0.045 * pant - 0.06 * fear * (1 - m.jog), twist + turnNow * 0.55, -0.022 * sin1 * stepAmp - 0.026 * rest + toArm * (kid ? 0.10 : 0.06) + 0.06 * fear * Math.sin(clock * 8.5));
    if (puffNow > 0.01 || hipsNow > 0.01) {
      _q3.copy(pel.quaternion).multiply(bone.spine.quaternion);
      _cp.set(0, spineUp, spineZ).applyQuaternion(pel.quaternion).add(pel.position); _v.set(0, chestUp, chestZ).applyQuaternion(_q3); _cp.add(_v);
      _cq.copy(_q3).multiply(bone.chest.quaternion);
    }
    const swing = G.armSwing * stepAmp * (1 - 0.8 * fear);
    poseArm(0, -cosLate * swing, breathe);
    poseArm(1, cosLate * swing, breathe);

    // ------------------------------------------------------------- the head
    const idleYaw = standing ? 0 : 0.03 * Math.sin(clock * 0.9);
    const quick = mix(5.5, 11, fear);
    yawNow = damp(yawNow, mix(idleYaw, yawAim, m.look), quick, dt);
    pitchNow = damp(pitchNow, mix(0.02, clamp(pitchTo, -0.55, 0.45), m.look), quick, dt);
    const headYaw = yawNow * 0.86 - twist * 1.2;
    bone.neck.rotation.set(pitchNow * 0.35 - lean * 0.45 - 0.40 * puffNow, headYaw * 0.35, 0);
    bone.head.rotation.set(pitchNow * 0.5 - lean * 0.45 + 0.012 * Math.cos(phase * 2 * TAU) * stepAmp - 0.36 * puffNow - 0.02 * pant + 0.05 * chatNow * Math.sin(clock * 3.1), headYaw * 0.65,
      0.055 * m.waveSide * waveNow * Math.sin(clock * 2.1) + 0.05 * m.waveSide * waveNow - 0.35 * bone.chest.rotation.z + (long ? 0.05 * (1 - fear) * m.look : 0) + 0.05 * fear * Math.sin(clock * 19));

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
    // Four shapes of the face, and how much of each. A smile takes the lower lids up
    // with it; looking down takes the upper ones down.
    smile = damp(smile, clamp01((0.85 + 0.15 * Math.sin(clock * 1.3)) * waveNow + 0.30 * m.joy + 0.28 * chatNow * ss(-0.2, 0.6, Math.sin(clock * 0.9)) + 0.22) * (1 - fear) * (1 - 0.7 * puffNow), waveNow > smile ? 7 : 2.5, dt);
    // (A wave is a smile with a word or two in it. Wider than this and from across the road it is a scream.)
    // (And never nearly shut: through a slit only the teeth at the two corners show, and those are fangs.)
    jaw = damp(jaw, waveNow * (0.068 + 0.022 * Math.sin(clock * 9) * Math.sin(clock * 2.3)) + 0.06 * m.jog * (1 - fear) + chatNow * (0.13 + 0.13 * Math.sin(clock * 11) * Math.sin(clock * 3.7))
      + fear * (0.46 + 0.09 * Math.sin(clock * 23)) + puffNow * (0.28 + 0.08 * Math.sin(clock * 9.2)), 14, dt);
    // Across the road there are no teeth to see, only a hole: so there he smiles with his mouth shut. And so he does close to, unless he is waving.
    face.set(smile, clamp01(jaw) - 0.07 * smile * (1 - fear) * (far ? 1 : 1 - clamp01(waveNow)), clamp01(clamp01(shut) * (1 - 0.6 * fear) + 0.9 * Math.max(0, ey) + 0.10 * puffNow - 0.05 * fear), fear);

    // ------------------------------------------------- what hangs and swings
    // A damped spring shaken by the steps: the jacket's fronts, the belt's ends.
    const st = Math.min(dt, 0.02);
    const push = 0.10 * stepAmp * Math.sin(phase * 2 * TAU) + 0.16 * m.jog + 0.5 * (hipNow - want) + up * 1.6;
    swingV += ((push - swingA) * 130 - swingV * 9) * st;
    swingA = clamp(swingA + swingV * st, -0.12, 0.6);
    if (long) {
      // Hair is heavy and late. It streams out behind at a run, goes on turning
      // when the head has stopped, and hangs straight down whatever the back does.
      const bend = lean + 1.04 * puffNow - 0.15 * fear;
      const bob = Math.sin(phase * 2 * TAU + 0.8);
      const back = 0.055 * m.v * (1 - 0.35 * fear) + 0.10 * bob * stepAmp * (1 + m.jog) + up * 2.4 - bend;
      fallV += ((back - fallA) * 60 - fallV * 6.5) * st; fallA = clamp(fallA + fallV * st, -1.1, 1.0);
      const headAt = headYaw + turnNow + m.h, spin = dt > 0 ? clamp(wrapPi(headAt - headWas) / dt, -9, 9) : 0; headWas = headAt;
      const tilt = -(0.75 * (pel.rotation.z + bone.spine.rotation.z + bone.chest.rotation.z)) - 0.10 * sin1 * stepAmp * (1 + m.jog);
      sideV += ((tilt - sideA) * 46 - sideV * 4.6) * st; sideA = clamp(sideA + sideV * st, -0.4, 0.4);
      const trail = clamp(-0.045 * spin, -0.28, 0.28), withHead = 0.42 * headYaw + trail;
      // What lies on the back cannot go through it, nor what lies in front.
      bone.swing.rotation.set(clamp(fallA, -0.03, 1), withHead, sideA);
      bone.swingL.rotation.set(clamp(fallA * 0.75, -0.42, 0.55), withHead, sideA + 0.10 * Math.max(0, fallA));
      bone.swingR.rotation.set(clamp(fallA, -0.70, 0.02) - 0.10 * m.jog * (0.6 + 0.6 * bob), withHead, sideA - 0.14 * Math.abs(fallA));
    } else {
      bone.swingL.rotation.set(-swingA * (kid ? 1.6 : 0.8), 0, 0.05 * sin1 * stepAmp + (kid ? 0.6 : 0.35) * swingA);
      bone.swingR.rotation.set(-swingA * (kid ? 1.4 : 0.8), 0, 0.05 * sin1 * stepAmp - (kid ? 0.5 : 0.35) * swingA);
    }

    mesh.position.set(m.x, m.y, m.z);
    mesh.rotation.y = m.h;
  }

  return {
    kind, mesh, m, foot, bone, height: K.height, place, update,
    /** Off the ground with a start, and down again. */
    startle() { hopT = 0; },
    /** The middling version, for when they are far enough off that it cannot be told. */
    set far(v) { if (v !== far) { far = v; choose(); } },
    get far() { return far; },
    /** How many real pixels tall he is in the picture. */
    set tall(v) { tall = v; choose(); },
    /** How high the joint of the toes is in a shoe that stands on the ground. */
    toeY: J.toeL[1],
    /** For the check that nothing comes through the clothes: what there is, and the body a phone sees close to. */
    parts: M.parts.split(' '), near: LEVELS[1],
    /** True while either foot is off its mark or the body is moving. */
    get busy() { return !standing; },
    get waving() { return waveNow; },
    get fear() { return fear; },
    get triangles() { return LEVELS[far ? 1 : level].count / 3; }, get midTriangles() { return LEVELS[far ? level : 2].count / 3; }, shadowTriangles: LEVELS[3].count / 3,
  };
}
