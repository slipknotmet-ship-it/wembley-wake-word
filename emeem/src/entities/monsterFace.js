import * as THREE from 'three';
import { createSlip } from './monsterSlip.js';
import { CONFIG as DEFAULT_CONFIG } from '../core/config.js';
import {
  BONES, BONE, HIP_X, HIP_Y, KNEE_Y, ANKLE_Y, SHOULDER_X, SHOULDER_Y, UPPER_ARM, FOREARM, ARM_BIND, HAND_S,
  buildTrunk, buildHands, buildFeet, buildToes, buildNails, buildShorts, weightsAt, armDist, armParam, smoothstep, gauss, clamp01,
} from './monsterBody.js';
import {
  MORPHS, FACE_UV, MOUTH_Y, EYE_X, EYE_Y, EYE_R, LENS,
  faceHole, faceEdge, buildSheet, buildLid, buildHair, buildMouth, buildEyes, buildFrames, buildLenses, eyeCentre, glassesPlane, rng,
} from './monsterHead.js';
import { buildMaterials } from './monsterSkin.js';

/**
 * entities/monsterFace.js  -  THE PROTECTOR OF EMEEM LAND.
 *
 * A headless giant that walks upright. There is no head: the face IS the body.
 *   - black glasses across the chest, with a man's wet eyes behind them
 *   - the collarbones are the brows, the breastbone runs down into the nose
 *   - the belly fold is the mouth, turned down in a frown
 *   - arms at the sides, dark shorts at the waist
 *
 * It used to be a trunk with capsules pushed into it. It is now one continuous
 * skin on a skeleton, and this file is the part that knows it is alive:
 *
 *   monsterBody.js   the flesh as a distance field, polygonised; skin weights
 *   monsterHead.js   the face sculpted onto it, its expressions; eyes, teeth,
 *                    hair, glasses
 *   monsterSkin.js   the textures and shaders
 *   monsterFace.js   the rig: bones, gait, breath, gaze, expression  <- here
 *
 * WHAT CARRIES THE ANGER, in the order fog takes it away:
 *   1. silhouette - it hunches, the shoulders rise, the arms come off the ribs;
 *   2. the black glasses, which are broken at the bridge and hinge into a V;
 *   3. the dark brow and the dark line of the mouth, both dragged toward the
 *      nose; then the mouth itself, which starts to show its teeth;
 *   4. the eyes, half shut and bored at tier one and wide and bloodshot at the
 *      top;
 *   5. colour, last. It flushes, it sweats and its veins stand up.
 *
 * BUDGET: eight draw calls (skin, face, shorts, mouth, eyes, hair, frames, lenses),
 * a little under 45k triangles close to, about half of that past 26 m.
 * update() allocates nothing and only SETS transforms, so a long run cannot
 * drift the pose; it costs about twenty microseconds.
 */

// The module-scope alias lets buildFace default its own THREE argument while
// still shadowing it inside the function body (tests inject their own).
const THREE_NS = THREE;
const EMPTY_OPTS = {};
const TAU = Math.PI * 2;

const lerp = (a, b, t) => a + (b - a) * t;
/** A caller's number, or `d` if it is not one. Springs, phases and eased values
 *  remember, so a single NaN let in here would leave it broken for the rest of
 *  the run. */
const num = (v, d) => (Number.isFinite(v) ? v : d);
/** Frame-rate independent exponential approach. */
const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
/** Cheap wandering value in about -1..1, for everything that must not loop. */
const wander = (t, k) => Math.sin(t * 1.00 + k) * 0.5 + Math.sin(t * 2.31 + k * 2.7) * 0.3 + Math.sin(t * 5.17 + k * 1.3) * 0.2;

const HEIGHT = 3.40;

/** Metres from the camera past which the light version of the skin is drawn, for
 *  a creature of scale 1. It grows with him: at twice the size he covers the same
 *  part of the screen from twice as far off. */
const FAR = 26;

// ------------------------------------------------------------- animation ---
const LEAN_IDLE = 0.045;    // radians of forward hip lean when calm
const LEAN_ANGER = 0.240;   // extra lean at full anger: a stalking hunch
/** Where a sole touches the ground, in its own bone's frame: [y, z] of the heel
 *  and the ball from the ankle, and of the toe tips from the ball. */
const HEEL = [-0.121, 0.115];
const BALL = [-0.126, -0.300];
const TOES = [-0.040, -0.125];
/** Thigh and shin as straight lines from joint to joint: how long, and how many
 *  radians each leans off its own bone. */
const THIGH = [Math.hypot(HIP_Y - KNEE_Y, 0.02), Math.atan2(0.02, HIP_Y - KNEE_Y)];
const SHIN = [Math.hypot(KNEE_Y - ANKLE_Y, 0.02), Math.atan2(-0.02, KNEE_Y - ANKLE_Y)];

/**
 * SWIMMING.
 *
 * How far the whole rig drops when it is fully in the water. The world is flat
 * and its ground plane is opaque, so anything below the feet line is simply
 * occluded - which is exactly the effect wanted: the legs disappear under the
 * surface and the torso stays above it, for free, with no clipping plane and no
 * second material.
 *
 * 1.20 of a 3.40m rig puts the waterline just under the hips (1.40). It is in
 * rig-local metres, so it scales with the creature: at THE END's 2.1x it sinks
 * 2.52m and the hips still ride 0.42m clear.
 *
 * It swims UPRIGHT and hauling, not prone. There is no head on this thing - the
 * face IS the torso - so a front-crawl would put the one part of it the player
 * needs to read face-down in the lake.
 */
const SWIM_SINK = 1.20;
/** Strokes per second at rest, and how much the pace adds. */
const SWIM_RATE = 0.62;
const SWIM_RATE_PER_SPEED = 0.30;
const KICK_PER_STROKE = 1.7;   // legs kick off-cadence from the arms
const STRIDE_LENGTH = 1.35; // metres of ground per stride, sets the cadence
/** Radians each half of the glasses turns into the scowl. Less than it was as a
 *  pair of floating lenses: past about this they stop looking worn. */
const BROW_TILT = 0.235;

/** Where each bone sits in the bind pose, and on what. */
const RIG = [
  // name, parent, x, y, z
  ['hips', null, 0, HIP_Y, 0],
  ['spine', 'hips', 0, 1.66, 0.06],
  ['belly', 'spine', 0, 1.90, -0.18],
  ['chest', 'spine', 0, 2.34, 0.08],
  // Carries the skin of the chest and everything mounted on it, so that it can
  // swell with a breath without inflating the arms as well.
  ['ribs', 'chest', 0, 2.56, 0.06],
];

/**
 * Builds the Protector.
 *
 * @param {object} T THREE namespace (injected so the module is testable).
 * @param {object} C the game CONFIG.
 * @returns {{group: object, height: number, setAnger: Function,
 *            setMouthOpen: Function, update: Function, reset: Function,
 *            dispose: Function}}
 */
export function buildFace(T = THREE_NS, C = DEFAULT_CONFIG) {
  const PAL = (C && C.palette) || {};
  const shadows = !!(C && C.render && C.render.shadows);

  const geometries = [];
  const keepGeo = (g) => { geometries.push(g); return g; };

  // ============================================================ skeleton ===
  const group = new T.Group();
  group.name = 'monsterFace';
  // rig carries the walk (bob + roll) for the whole animal including the legs.
  const rig = new T.Group();
  group.add(rig);

  const bones = BONES.map((n) => { const b = new T.Bone(); b.name = n; return b; });
  const B = (n) => bones[BONE[n]];
  const bindAt = {};      // bone -> bind position in the body frame
  const attach = (name, parent, x, y, z) => {
    const b = B(name);
    bindAt[name] = [x, y, z];
    const p = parent ? bindAt[parent] : [0, 0, 0];
    b.position.set(x - p[0], y - p[1], z - p[2]);
    (parent ? B(parent) : rig).add(b);
    return b;
  };
  for (const [n, p, x, y, z] of RIG) attach(n, p, x, y, z);

  const eyeC = eyeCentre();
  for (const [s, sg] of [['L', -1], ['R', 1]]) {
    attach('clav' + s, 'chest', sg * 0.24, 2.98, 0.05);
    const a = attach('arm' + s, 'clav' + s, sg * SHOULDER_X, SHOULDER_Y, 0);
    // The arm hangs down -Y in its own frame and is MODELLED swung out, so the
    // bind pose carries that swing. Animation sets rotation outright.
    a.rotation.z = sg * ARM_BIND;
    const chain = (name, parent, drop, x, z) => { const b = B(name); b.position.set(x || 0, -drop, z || 0); B(parent).add(b); return b; };
    chain('fore' + s, 'arm' + s, UPPER_ARM);
    chain('hand' + s, 'fore' + s, FOREARM);
    chain('fing' + s, 'hand' + s, 0.205 * HAND_S);
    chain('tip' + s, 'fing' + s, 0.110 * HAND_S);
    chain('thumb' + s, 'hand' + s, 0.080 * HAND_S, sg * -0.022, -0.080 * HAND_S);

    // Legs hang off the rig, not the hips: the waistband belongs to the legs,
    // and the trunk leans over the top of them.
    attach('thigh' + s, null, sg * HIP_X, HIP_Y, 0.02);
    attach('shin' + s, 'thigh' + s, sg * HIP_X, KNEE_Y, 0.0);
    attach('foot' + s, 'shin' + s, sg * HIP_X, ANKLE_Y, 0.02);
    attach('toe' + s, 'foot' + s, sg * HIP_X, 0.045, -0.31);

    attach('eye' + s, 'ribs', sg * eyeC[0], eyeC[1], eyeC[2]);
    attach('lidU' + s, 'ribs', sg * eyeC[0], eyeC[1], eyeC[2]);
    attach('lidD' + s, 'ribs', sg * eyeC[0], eyeC[1], eyeC[2]);
    attach('glass' + s, 'ribs', 0, LENS.y + 0.068, eyeC[2] - EYE_R * 1.1 - 0.03);
  }
  attach('jawU', 'belly', 0, MOUTH_Y, -0.45);
  attach('jawD', 'belly', 0, MOUTH_Y, -0.45);
  attach('tongue', 'jawD', 0, MOUTH_Y - 0.12, -0.35);

  group.updateMatrixWorld(true);
  const skeleton = new T.Skeleton(bones);
  const IDENTITY = new T.Matrix4();

  // =========================================================== materials ===
  const mats = buildMaterials(T, PAL, 4);
  const U = mats.uniforms;

  // ============================================================== meshes ===
  // Bounds cannot be read off a bind pose that throws its arms about, so every
  // piece gets one generous sphere round the whole animal.
  const BOUNDS = new T.Sphere(new T.Vector3(0, 1.6, 0), 2.9);
  const makeMesh = (geo, mat, name, cast) => {
    const m = new T.SkinnedMesh(geo, mat);
    m.name = name;
    m.bind(skeleton, IDENTITY);
    m.boundingSphere = BOUNDS.clone();
    m.castShadow = shadows && cast;
    m.receiveShadow = true;
    return m;
  };
  const f32 = (a, n) => new T.BufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), n);
  const setIndex = (g, idx, count) => g.setIndex(new T.BufferAttribute(count > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));

  /** Colour, mask and gloss for a point of bare skin, from where it is on him. */
  const paint = { r: 1, g: 1, b: 1, oil: 0, hair: 0, moist: 0 };
  const R = rng(5);
  function paintSkin(x, y, z, ny) {
    const ax = Math.abs(x);
    let r = 1, g = 1, b = 1;
    let arm = 0;
    if (ax > 0.45 && y > 1.2) { armDist(ax, y, z); arm = armParam(); }
    // Hands, elbows, knees and feet carry more blood than the trunk does.
    const hand = ax > 0.9 ? smoothstep(1.05, 1.45, arm) : 0;
    const tip = ax > 0.9 ? smoothstep(1.62, 1.82, arm) : 0;
    const elbow = ax > 0.8 ? gauss(arm - UPPER_ARM, 0.09) * smoothstep(0.02, 0.10, z) : 0;
    const knee = gauss(y - 0.74, 0.09) * smoothstep(-0.04, -0.14, z) * (y < 1 ? 1 : 0);
    const foot = smoothstep(0.42, 0.04, y);
    const red = 0.30 * hand + 0.30 * tip + 0.35 * elbow + 0.32 * knee + 0.24 * foot
      + 0.16 * smoothstep(2.95, 3.2, y) * smoothstep(0.1, 0.6, ny);
    r *= 1 + 0.05 * red; g *= 1 - 0.44 * red; b *= 1 - 0.40 * red;
    // Livid lower legs: blood that is not getting back up.
    const liv = smoothstep(0.85, 0.25, y) * 0.24;
    r *= 1 - 0.32 * liv; g *= 1 - 0.42 * liv; b *= 1 - 0.18 * liv;
    // Dirt, climbing from the soles and worked into the hands.
    const patchy = 0.5 + 0.25 * Math.sin(x * 31 + z * 17 + y * 9) + 0.25 * Math.sin(z * 43 - x * 13 + y * 23);
    const muck = clamp01(1.05 * smoothstep(0.75, 0.04, y + 0.34 * patchy) + (y < 0.05 ? 0.5 : 0)
      + 0.42 * tip + 0.34 * hand * patchy + 0.22 * elbow + 0.45 * knee * patchy);
    r = lerp(r, 0.26, muck * 0.74); g = lerp(g, 0.25, muck * 0.74); b = lerp(b, 0.21, muck * 0.74);
    paint.r = r; paint.g = g; paint.b = b;
    // Oil across the shoulders and down the middle of the back; hair on the
    // forearms, the shins, the shoulders and the small of the back.
    paint.oil = clamp01(0.55 * smoothstep(2.6, 3.1, y) + 0.35 * gauss(x, 0.2) * (y > 1.5 ? 1 : 0));
    paint.hair = clamp01(0.85 * smoothstep(0.70, 0.95, arm) * (1 - smoothstep(1.28, 1.45, arm)) * (ax > 0.8 ? 1 : 0)
      + 0.80 * smoothstep(0.16, 0.30, y) * (1 - smoothstep(0.62, 0.95, y))
      + smoothstep(0.02, 0.26, z) * (0.62 * smoothstep(0.1, 0.5, ax) * gauss(y - 2.98, 0.24) + 0.55 * gauss(x, 0.26) * gauss(y - 1.66, 0.20))
      + 0.10);
    paint.moist = 0;
  }

  /** Several body pieces into one skin geometry. */
  function mergeSkin(pieces) {
    let n = 0, ni = 0;
    for (const p of pieces) { n += p.count; ni += p.index.length; }
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const mask = new Float32Array(n * 4), spec = new Float32Array(n * 2), uv = new Float32Array(n * 2);
    const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    const idx = new Uint32Array(ni);
    let o = 0, io = 0;
    for (const p of pieces) {
      pos.set(p.pos, o * 3); nrm.set(p.nrm, o * 3); si.set(p.idx, o * 4); sw.set(p.wgt, o * 4);
      for (let i = 0; i < p.count; i++) {
        const v = o + i;
        paintSkin(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2], p.nrm[i * 3 + 1]);
        if (p.nail) {             // thick, yellow, and black along the edge
          const k = p.nail[i];
          paint.r = 0.98 * k; paint.g = 0.90 * k; paint.b = 0.74 * k;
          paint.moist = 0.42; paint.hair = 0;
        }
        col[v * 3] = paint.r; col[v * 3 + 1] = paint.g; col[v * 3 + 2] = paint.b;
        mask[v * 4] = p.ao[i]; mask[v * 4 + 1] = paint.oil; mask[v * 4 + 3] = paint.hair;
        spec[v * 2 + 1] = paint.moist;
      }
      for (let i = 0; i < p.index.length; i++) idx[io + i] = p.index[i] + o;
      o += p.count; io += p.index.length;
    }
    const g = keepGeo(new T.BufferGeometry());
    setIndex(g, idx, n);
    g.setAttribute('position', f32(pos, 3)); g.setAttribute('normal', f32(nrm, 3)); g.setAttribute('color', f32(col, 3));
    g.setAttribute('uv', f32(uv, 2)); g.setAttribute('aMask', f32(mask, 4)); g.setAttribute('aSpec', f32(spec, 2));
    g.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); g.setAttribute('skinWeight', f32(sw, 4));
    return g;
  }

  const trunk = buildTrunk(0.052, faceHole);
  const hands = buildHands(0.0225);
  const feet = buildFeet(0.032);
  const geoBody = mergeSkin([trunk, hands, feet, buildToes(0.0185), buildNails()]);
  const geoBodyFar = mergeSkin([buildTrunk(0.082, faceHole), buildHands(0.036), buildFeet(0.055), buildToes(0.036)]);

  // --------------------------------------------------------------- shorts ---
  const cloth = buildShorts(0.047);
  const geoShorts = keepGeo(new T.BufferGeometry());
  {
    const n = cloth.count;
    const col = new Float32Array(n * 3), mask = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const y = cloth.pos[i * 3 + 1];
      const grub = 1 - 0.25 * smoothstep(1.1, 0.88, y);
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = grub;
      mask[i * 4] = cloth.ao[i];
    }
    setIndex(geoShorts, cloth.index, n);
    geoShorts.setAttribute('position', f32(cloth.pos, 3)); geoShorts.setAttribute('normal', f32(cloth.nrm, 3));
    geoShorts.setAttribute('color', f32(col, 3)); geoShorts.setAttribute('aMask', f32(mask, 4));
    geoShorts.setAttribute('aSpec', f32(new Float32Array(n * 2), 2)); geoShorts.setAttribute('uv', f32(new Float32Array(n * 2), 2));
    geoShorts.setAttribute('skinIndex', new T.BufferAttribute(cloth.idx, 4)); geoShorts.setAttribute('skinWeight', f32(cloth.wgt, 4));
  }

  // ----------------------------------------------------------------- face ---
  /**
   * The sheet and the lids are one geometry: they share a material, and the lids
   * just carry the bones they need.
   */
  function faceGeometry(sheet, lids) {
    const lidN = lids.reduce((s, l) => s + l.count, 0);
    const n = sheet.count + lidN;
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const mask = new Float32Array(n * 4), spec = new Float32Array(n * 2), uv = new Float32Array(n * 2);
    const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    const dp = MORPHS.map(() => new Float32Array(n * 3)), dn = MORPHS.map(() => new Float32Array(n * 3));
    const idx = Array.from(sheet.index);

    pos.set(sheet.pos[0]); nrm.set(sheet.nrm[0]); si.set(sheet.idx); sw.set(sheet.wgt);
    for (let m = 0; m < MORPHS.length; m++) {
      const P = sheet.pos[m + 1], N = sheet.nrm[m + 1];
      for (let k = 0; k < sheet.count * 3; k++) { dp[m][k] = P[k] - sheet.pos[0][k]; dn[m][k] = N[k] - sheet.nrm[0][k]; }
    }
    for (let v = 0; v < sheet.count; v++) {
      const x = sheet.canon[v * 2], y = sheet.canon[v * 2 + 1], ax = Math.abs(x);
      paintSkin(sheet.base[v * 3], sheet.base[v * 3 + 1], sheet.base[v * 3 + 2], sheet.bnrm[v * 3 + 1]);
      let r = paint.r, g = paint.g, b = paint.b, oil = paint.oil, moist = 0;
      const edge = faceEdge(x, y);
      const er = Math.hypot((ax - EYE_X) / 1.1, (y - EYE_Y) / 0.95) / EYE_R;
      // Raw round the eyes and the wings of the nose, grey in the sockets.
      const rim = gauss(er - 1.02, 0.20), sock = gauss(er - 1.30, 0.42) * (y < EYE_Y + 0.05 ? 1 : 0.55);
      const wing = gauss(ax - 0.10, 0.07) * gauss(y - 2.44, 0.06), tipN = gauss(x, 0.09) * gauss(y - 2.48, 0.07);
      const cheek = gauss(ax - 0.38, 0.13) * gauss(y - 2.56, 0.13);
      const red = clamp01(0.62 * rim + 0.46 * wing + 0.50 * tipN + 0.24 * cheek);
      r *= 1 + 0.06 * red; g *= 1 - 0.42 * red; b *= 1 - 0.38 * red;
      r *= 1 - 0.22 * sock; g *= 1 - 0.36 * sock; b *= 1 - 0.20 * sock;
      oil = lerp(oil, clamp01(oil * 0.5 + 0.95 * gauss(x, 0.10) * smoothstep(2.35, 2.45, y) + 0.5 * smoothstep(2.98, 3.08, y) + 0.4 * cheek), edge);
      // Skin under thick hair: it is shaded by the hair, and grey with stumps.
      const yb = 3.058 + 0.030 * Math.sin((ax - 0.08) * 6.2) - 0.03 * smoothstep(0.40, 0.55, ax);
      const furred = Math.max(0.80 * gauss(y - yb, 0.036) * smoothstep(0.05, 0.10, ax) * (1 - smoothstep(0.42, 0.54, ax)),
        0.80 * smoothstep(0.060, 0.095, y - MOUTH_Y) * (1 - smoothstep(0.13, 0.25, y - MOUTH_Y + ax * 0.25)) * (1 - smoothstep(0.30, 0.38, ax)));
      r *= 1 - furred; g *= 1 - 0.97 * furred; b *= 1 - 0.94 * furred;
      const d = y - MOUTH_Y;
      if (sheet.kind[v] === 0) {
        // Lips: thin, bitten, more brown than pink.
        const u = ax / 0.430;
        const lip = (1 - smoothstep(0.80, 1.02, u)) * (d >= 0 ? 1 - smoothstep(0.036, 0.056, d) : 1 - smoothstep(0.044, 0.068, -d));
        r = lerp(r, 0.76, lip); g = lerp(g, 0.52, lip); b = lerp(b, 0.54, lip);
        moist = 0.40 * lip * (1 - smoothstep(0.0, 0.034, Math.abs(d)));
        const line = Math.exp(-((d / 0.007) ** 2)) * (1 - smoothstep(0.98, 1.22, u));
        r *= 1 - 0.62 * line; g *= 1 - 0.72 * line; b *= 1 - 0.72 * line;
      } else {
        const dep = [0, 0.85, 0.66, 0.26, 0.22, 0.55, 0.85, 0.80][sheet.kind[v]];
        r = 0.86 * dep; g = 0.36 * dep; b = 0.38 * dep; moist = 1; oil = 0;
      }
      col[v * 3] = r; col[v * 3 + 1] = g; col[v * 3 + 2] = b;
      mask[v * 4] = sheet.ao[v];
      mask[v * 4 + 1] = oil; mask[v * 4 + 2] = sheet.kind[v] ? 0 : edge; mask[v * 4 + 3] = lerp(paint.hair, 0.05, edge);
      spec[v * 2 + 1] = moist;
      uv[v * 2] = (x - FACE_UV.x0) / FACE_UV.w; uv[v * 2 + 1] = (y - FACE_UV.y0) / FACE_UV.h;
    }
    let o = sheet.count;
    for (const l of lids) {
      for (let i = 0; i < l.count; i++) {
        const v = o + i, q = l.tone[i];
        for (let k = 0; k < 3; k++) { pos[v * 3 + k] = l.pos[i * 3 + k]; nrm[v * 3 + k] = l.nrm[i * 3 + k]; }
        const wet = q === 0 ? 1 : q === 1 ? 0.7 : 0;
        // The wet edge is meat; the lid itself is thin, bruised and shiny.
        col[v * 3] = wet ? 0.95 : 0.93; col[v * 3 + 1] = wet ? 0.44 : 0.74; col[v * 3 + 2] = wet ? 0.42 : 0.76;
        mask[v * 4] = wet ? 0.85 : 0.95 - 0.10 * Math.max(0, q - 3); mask[v * 4 + 1] = 0.75;
        spec[v * 2 + 1] = wet;
        si[v * 4] = l.bone; sw[v * 4] = 1;
      }
      for (const i of l.index) idx.push(i + o);
      o += l.count;
    }
    const g = keepGeo(new T.BufferGeometry());
    setIndex(g, idx, n);
    g.setAttribute('position', f32(pos, 3)); g.setAttribute('normal', f32(nrm, 3)); g.setAttribute('color', f32(col, 3));
    g.setAttribute('uv', f32(uv, 2)); g.setAttribute('aMask', f32(mask, 4)); g.setAttribute('aSpec', f32(spec, 2));
    g.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); g.setAttribute('skinWeight', f32(sw, 4));
    g.morphTargetsRelative = true;
    g.morphAttributes.position = dp.map((a, i) => { const t = f32(a, 3); t.name = MORPHS[i]; return t; });
    g.morphAttributes.normal = dn.map((a, i) => { const t = f32(a, 3); t.name = MORPHS[i]; return t; });
    return g;
  }
  const makeLids = (cols, rows) => {
    const out = [];
    for (const [s, sg] of [['L', -1], ['R', 1]]) for (const up of [true, false]) {
      const l = buildLid([sg * eyeC[0], eyeC[1], eyeC[2]], up, cols, rows);
      l.bone = BONE[(up ? 'lidU' : 'lidD') + s];
      out.push(l);
    }
    return out;
  };
  const geoFace = faceGeometry(buildSheet({ cols: 66, low: 28, high: 54 }), makeLids(14, 7));
  const geoFaceFar = faceGeometry(buildSheet({ cols: 32, low: 13, high: 26, lap: 0.108 }), makeLids(8, 4));

  // ----------------------------------------------------------------- hair ---
  const geoHair = keepGeo(new T.BufferGeometry());
  {
    const h = buildHair(), n = h.count;
    const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) weightsAt(h.root[i * 3] || 1e-6, h.root[i * 3 + 1], h.root[i * 3 + 2], si, sw, i * 4);
    setIndex(geoHair, h.index, n);
    geoHair.setAttribute('position', f32(h.pos, 3)); geoHair.setAttribute('normal', f32(h.nrm, 3)); geoHair.setAttribute('aHair', f32(h.card, 4));
    geoHair.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); geoHair.setAttribute('skinWeight', f32(sw, 4));
    geoHair.morphTargetsRelative = true;
    geoHair.morphAttributes.position = h.delta.map((a, i) => { const t = f32(a, 3); t.name = MORPHS[i]; return t; });
  }

  // ------------------------------------------------- everything on one bone ---
  function rigid(p, extra) {
    const g = keepGeo(new T.BufferGeometry());
    const si = new Uint8Array(p.count * 4), sw = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) { si[i * 4] = p.bone[i]; sw[i * 4] = 1; }
    setIndex(g, p.index, p.count);
    g.setAttribute('position', f32(p.pos, 3)); g.setAttribute('normal', f32(p.nrm, 3));
    g.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); g.setAttribute('skinWeight', f32(sw, 4));
    for (const k in extra) g.setAttribute(k, extra[k]);
    return g;
  }
  const mouth = buildMouth();
  const eyes = buildEyes(eyeC);
  const zAt = glassesPlane(eyeC);
  const frames = buildFrames(zAt);
  const lenses = buildLenses(zAt);
  const frameCol = new Float32Array(frames.count * 3);
  for (let i = 0; i < frames.count; i++) {
    const t = frames.tint[i] ? 0.012 : 0.40 + 0.10 * R();
    frameCol[i * 3] = t; frameCol[i * 3 + 1] = t * (frames.tint[i] ? 1 : 0.90); frameCol[i * 3 + 2] = t * (frames.tint[i] ? 1.1 : 0.70);
  }

  const bodyMesh = makeMesh(geoBody, mats.skin, 'protectorSkin', true);
  const faceMesh = makeMesh(geoFace, mats.skin, 'protectorFace', true);
  const bodyFar = makeMesh(geoBodyFar, mats.skin, 'protectorSkinFar', true);
  const faceFar = makeMesh(geoFaceFar, mats.skin, 'protectorFaceFar', true);
  const near = new T.Group(); near.add(bodyMesh, faceMesh);
  const far = new T.Group(); far.add(bodyFar, faceFar);
  // three picks the level per CAMERA, which is the point: the portrait inset
  // stands four metres off it however far away the player is.
  const lod = new T.LOD();
  lod.addLevel(near, 0);
  lod.addLevel(far, FAR, 0.08);
  group.add(lod);
  group.add(makeMesh(geoShorts, mats.shorts, 'protectorShorts', true));
  group.add(makeMesh(rigid(mouth, { color: f32(mouth.col, 3) }), mats.mouth, 'protectorMouth', false));
  group.add(makeMesh(rigid(eyes, { aEye: f32(eyes.eye, 4) }), mats.eye, 'protectorEyes', false));
  group.add(makeMesh(rigid(frames, { color: f32(frameCol, 3) }), mats.frame, 'protectorGlasses', false));
  // At every distance: the brows and the moustache are half of who he is.
  const hairMesh = makeMesh(geoHair, mats.hair, 'protectorHair', false);
  group.add(hairMesh);
  const lensMesh = makeMesh(rigid(lenses, { uv: f32(lenses.uv, 2) }), mats.lens, 'protectorLenses', false);
  lensMesh.renderOrder = 2;   // draw after the eyes so the tint composites over them
  lensMesh.receiveShadow = false;
  group.add(lensMesh);

  /** The paired bones by side, so that a frame looks nothing up by name. */
  const limbs = [['L', -1], ['R', 1]].map(([s, sg]) => {
    const J = { sg };
    for (const n of ['clav', 'arm', 'fore', 'hand', 'fing', 'tip', 'thumb', 'thigh', 'shin', 'foot', 'toe', 'eye', 'lidU', 'lidD']) J[n] = B(n + s);
    return J;
  });
  const morphs = [faceMesh.morphTargetInfluences, faceFar.morphTargetInfluences, hairMesh.morphTargetInfluences];

  // ============================================================== state ====
  let anger = 0;
  let mouthOpen = 0;
  let clock = 0;
  // Breath and jaw run on phases of their own rather than on rate x clock. Both
  // rates move with the distance to the player, and a rate multiplied by a clock
  // ten minutes old turns the smallest change in it into whole cycles: he used
  // to start shaking a couple of minutes into a run and get worse from there.
  let breathPhase = 0;
  let chewPhase = 0;
  let gait = 0;
  let gaitSpeed = 0;
  let lastProx = 0;
  let sweat = 0.1;
  let wet = 0;
  let swimAmt = 0;    // eased 0..1, so entering the water is not a snap
  let swimPhase = 0;
  let kickPhase = 0;
  let daze = 0;       // eyes going round after a stone on the head...
  let wince = 0;      // ...and screwed shut when it lands
  let stoop = 0;      // how far forward the trunk is tipped, for the eyes to undo

  // Gaze: where the eyes are, where they are going, and when they next jump.
  const gaze = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, next: 0, away: 0, seed: 1 };
  const blink = { t: 1, next: 2.0 };
  const dice = rng(271828);
  // Belly on a spring: it arrives after the hips do.
  const gut = { y: 0, vy: 0, z: 0, vz: 0, lastY: 0, lastZ: 0, x: 0, vx: 0, lastX: 0 };

  /**
   * Writes the whole expression from stored state. Called by the setters AND by
   * update(), so the pose is correct whichever the caller touches, and is pure
   * assignment throughout - no accumulation, no drift.
   */
  function applyExpression() {
    // Front-loaded, not eased: a smoothstep spends the first third of the
    // range doing almost nothing, and the player has to be able to SEE the tier
    // tick over the instant it happens. pow(0.78) still lands exactly on 0 and
    // 1, so calm is genuinely placid and furious is genuinely the extreme.
    const scowl = (anger <= 0 ? 0 : Math.pow(anger, 0.78)) * (1 - 0.8 * daze);

    // Involuntary mouth motion: a shallow pant that scales with anger, and a
    // chewing chomp that only shows up once it is close enough to matter.
    const pant = 0.10 * anger * (0.5 + 0.5 * Math.sin(breathPhase * 2));
    const chew = 0.20 * anger * lastProx * (0.5 + 0.5 * Math.sin(chewPhase));
    const maw = clamp01(Math.max(mouthOpen * (1 - daze) + pant + chew, 0.62 * wince, 0.30 * daze));
    // The lip comes off the teeth from half way up the ladder, twitching.
    const twitch = 0.10 * anger * Math.max(0, wander(clock * 3.1, 4));
    const snarl = clamp01(smoothstep(0.34, 0.95, anger) * 0.92 + twitch) * (1 - 0.55 * maw);

    for (let i = 0; i < 3; i++) { const m = morphs[i]; m[0] = scowl; m[1] = maw; m[2] = snarl; }

    // ------------------------------------------------------------ jaws
    // The upper teeth are set in the skull he has not got and barely move; the
    // lower ones go down with the belly.
    const jaw = B('jawD'), up = B('jawU');
    up.position.y = MOUTH_Y - bindAt.belly[1] + 0.052 * maw + 0.016 * snarl;
    jaw.position.y = MOUTH_Y - bindAt.belly[1] - 0.205 * maw - 0.014 * snarl;
    up.position.z = -0.45 - bindAt.belly[2] + 0.006 * (1 - maw);
    jaw.position.z = up.position.z;
    jaw.rotation.x = 0.16 * maw;
    B('tongue').rotation.x = -0.22 * maw + 0.05 * maw * Math.sin(clock * 5.3);
    B('tongue').rotation.z = 0.06 * maw * wander(clock * 1.7, 2);

    // --------------------------------------------------------- glasses
    // Inner edges drop, outer edges lift: the classic angry brow, worn as a
    // pair of glasses that have been snapped in half and taped.
    const tilt = BROW_TILT * scowl;
    const gl = B('glassL'), gr = B('glassR');
    gl.rotation.set(0.05 * scowl, 0, -tilt + 0.028);     // never quite straight
    gr.rotation.set(0.05 * scowl, 0, tilt + 0.020);
    gl.position.y = LENS.y + 0.068 - bindAt.ribs[1] - 0.034 * scowl;
    gr.position.y = gl.position.y - 0.004;
    gl.position.z = eyeC[2] - EYE_R * 1.1 - 0.03 - bindAt.ribs[2] - 0.030 * scowl;
    gr.position.z = gl.position.z;

    // ------------------------------------------------------------ lids
    // Half shut and bored; then level; then wide open with white all round.
    const shut = Math.max(blink.t < 1 ? Math.sin(Math.PI * Math.pow(clamp01(blink.t), 0.72)) : 0, wince, 0.42 * daze);
    const open = clamp01(0.20 + 0.80 * smoothstep(0.02, 0.85, anger) + 0.12 * lastProx);
    // Radians above and below the line of the lids. The gaze carries them.
    const gp = lerp(gaze.pitch, 0.24 * Math.sin(clock * 7.3), daze), gy = lerp(gaze.yaw, 0.40 * Math.cos(clock * 7.3), daze);
    const upA = lerp(lerp(0.20, 0.66, open) + gp * 0.75, -0.20, shut);
    const dnA = lerp(lerp(0.26, 0.47, open) - gp * 0.45, 0.225, shut);
    const cant = lerp(0.10, -0.16, scowl);               // sad outer corners, then angry ones
    for (let i = 0; i < 2; i++) {
      const J = limbs[i], sg = J.sg;
      const u = J.lidU, d = J.lidD;
      u.rotation.set(upA, 0, sg * -cant, 'ZXY');
      d.rotation.set(-dnA, 0, sg * -cant, 'ZXY');
      J.eye.rotation.set(gp, gy - sg * 0.03, 0, 'YXZ');
    }
    U.uLids.value.set(upA, dnA);
    U.uGaze.value = gp;
    U.uPupil.value = lerp(0.215, 0.105, smoothstep(0.1, 0.9, anger)) + 0.006 * Math.sin(clock * 2.3);
    U.uBlood.value = lerp(0.25, 1.0, smoothstep(0.15, 1.0, anger));
    U.uShine.value = 0.05 * smoothstep(0.60, 1.0, anger) * (0.75 + 0.25 * lastProx);

    // ----------------------------------------------------------- colour
    U.uFlush.value = smoothstep(0.08, 1.0, anger) * 0.62;
    U.uVein.value = 0.35 + 0.75 * smoothstep(0.25, 1.0, anger);
    U.uGape.value = clamp01(maw * 1.2 + snarl * 0.55);
    U.uSweat.value = sweat;
    U.uWet.value = wet;
  }

  /** 0..1 threat level. Drives the frown, the brow, the flush and the bulk. */
  function setAnger(t) {
    anger = clamp01(num(t, 0));
    applyExpression();
  }

  /** 0..1 maw. Roars and the final lunge drive this on top of anger. */
  function setMouthOpen(t) {
    mouthOpen = clamp01(num(t, 0));
    applyExpression();
  }

  /** Eyes: fixate, jump, fixate. They never glide, because eyes do not. */
  function updateGaze(step, o) {
    const targetYaw = clampAbs(num(o.lookYaw, 0), 0.42);
    // The chest is tipped forward and the eyes are set in it, so they roll up by
    // as much again to stay on you: looking out from under the brow.
    const targetPitch = clampAbs(num(o.lookPitch, -0.10) - stoop * 0.8, 0.34);
    gaze.next -= step;
    if (gaze.next <= 0) {
      // Calm, it lets its attention wander off you now and then. Angry, it
      // does not: only the tremor is left.
      const bored = dice() < 0.34 * (1 - anger) * (1 - lastProx);
      gaze.away = bored ? 1 : 0;
      gaze.toYaw = bored ? (dice() - 0.5) * 0.75 : (dice() - 0.5) * 0.07;
      gaze.toPitch = bored ? (dice() - 0.6) * 0.30 : (dice() - 0.5) * 0.05;
      gaze.next = bored ? 0.5 + 0.9 * dice() : 0.25 + 1.3 * dice() * (1 - 0.5 * anger);
      if (bored && dice() < 0.5) blink.next = 0;        // people blink on a big jump
    }
    const wy = gaze.away ? gaze.toYaw : targetYaw + gaze.toYaw;
    const wp = gaze.away ? gaze.toPitch : targetPitch + gaze.toPitch;
    gaze.yaw = damp(gaze.yaw, clampAbs(wy, 0.46), 38, step);
    gaze.pitch = damp(gaze.pitch, clampAbs(wp, 0.36), 38, step);

    blink.next -= step;
    if (blink.t < 1) blink.t = Math.min(1, blink.t + step / 0.20);
    else if (blink.next <= 0) {
      blink.t = 0;
      // The angrier it is the less it blinks. At the top it has stopped.
      blink.next = (1.8 + 3.4 * dice()) * (1 + 3.5 * anger * anger);
      if (dice() < 0.15 * (1 - anger)) blink.next = 0.28;
    }
  }

  /**
   * Keeps a sole out of the ground by bending the knee, and leaves the foot at
   * the angle it had. Without it one leg is always too long for the hips it
   * hangs from: he either wades in the turf or walks on a cushion of air, and
   * at twice the size the gap is as wide as your hand.
   */
  function plant(J) {
    const a1 = J.thigh.rotation.x + THIGH[1], a2 = J.thigh.rotation.x + J.shin.rotation.x + SHIN[1];
    const a3 = a2 - SHIN[1] + J.foot.rotation.x;
    const c = Math.cos(a3), s = Math.sin(a3), t = a3 + J.toe.rotation.x;
    let y = -THIGH[0] * Math.cos(a1) - SHIN[0] * Math.cos(a2);         // hip to ankle
    const z = -THIGH[0] * Math.sin(a1) - SHIN[0] * Math.sin(a2);
    const low = Math.min(HEEL[0] * c - HEEL[1] * s, BALL[0] * c - BALL[1] * s,
      J.toe.position.y * c - J.toe.position.z * s + TOES[0] * Math.cos(t) - TOES[1] * Math.sin(t));
    // The hips roll, which lifts one side and drops the other.
    const sole = rig.position.y + HIP_Y + y + low + J.sg * HIP_X * Math.sin(rig.rotation.z);
    if (sole >= 0) return;
    y -= sole;
    const d = Math.hypot(y, z), at = Math.atan2(-z, -y);
    const p2 = THIGH[0] * THIGH[0], q2 = SHIN[0] * SHIN[0];
    const thigh = at + Math.acos(Math.min(1, (p2 + d * d - q2) / (2 * THIGH[0] * d))) - THIGH[1];
    const shin = at - Math.acos(Math.min(1, (q2 + d * d - p2) / (2 * SHIN[0] * d))) - SHIN[1];
    J.thigh.rotation.x = thigh;
    J.shin.rotation.x = shin - thigh;
    J.foot.rotation.x = a3 - shin;
  }

  /**
   * @param {number} dt seconds
   * @param {object} opts { anger, proximity, speed, time, swim, lookYaw,
   *        lookPitch } - the last two are where the player is, in radians off
   *        the way it is facing
   */
  function update(dt, opts) {
    const o = opts || EMPTY_OPTS;
    const step = dt > 0 ? (dt < 0.1 ? dt : 0.1) : 0;
    clock = num(o.time, clock + step);
    anger = clamp01(num(o.anger, anger));
    lastProx = clamp01(num(o.proximity, lastProx));
    const prox = lastProx;
    const speed = Math.max(0, num(o.speed, 0));
    breathPhase = (breathPhase + (1.15 + 2.4 * anger + 1.4 * prox) * step) % TAU;
    chewPhase = (chewPhase + (4 + 6 * anger) * step) % TAU;

    const e = group.matrixWorld.elements;
    lod.levels[1].distance = FAR * Math.hypot(e[0], e[1], e[2]);

    // ------------------------------------------------------------- gait
    // Cadence falls out of the physics: metres per second over metres per
    // stride. A heavier, angrier animal takes longer, slower strides.
    gaitSpeed = damp(gaitSpeed, speed, 6, step);
    const walk = clamp01(gaitSpeed / 1.8);
    gait += TAU * (0.55 + gaitSpeed / STRIDE_LENGTH) * step;
    if (gait > TAU) gait -= TAU * Math.floor(gait / TAU);
    group.userData.gait = gait;                      // his feet come down by this: world/puddles.js

    const swing = Math.sin(gait);
    const legAmp = (0.30 + 0.26 * walk) * (0.35 + 0.65 * walk);

    // Legs hang down -Y; a positive rotation about X carries the foot toward
    // -Z, which is forward for this model. Knees fold BACKWARD (negative).
    const heavy = 0.35 + 0.65 * walk;
    for (let i = 0; i < 2; i++) {
      const J = limbs[i], sg = J.sg;
      const sw = -sg * swing;                        // left leads on +swing
      const vel = -sg * Math.cos(gait);              // + while the foot travels forward
      const thigh = J.thigh, shin = J.shin, foot = J.foot, toe = J.toe;
      thigh.rotation.x = sw * legAmp;
      // It folds as it comes through, which is when it has to clear the ground,
      // and gives a little again as the weight lands on it.
      const fold = Math.max(0, vel) * 0.95 + Math.max(0, -sw) * 0.35;
      const land = Math.max(0, sw) * Math.max(0, -vel) * 0.35;
      shin.rotation.x = -(0.10 + (fold * 0.85 + land) * walk);
      // Full cancellation of the hip+knee chain keeps the soles parallel to the
      // ground; the rest is the roll: heel first, flat, then off the toes.
      const heel = Math.max(0, sw) * 0.26 * walk;
      const push = Math.max(0, -sw) * Math.max(0, 0.35 + 0.65 * vel) * 0.60 * walk;
      foot.rotation.x = -(thigh.rotation.x + shin.rotation.x) + heel - push;
      toe.rotation.x = push * 0.95 - heel * 0.3;
      thigh.rotation.z = sg * (0.035 + 0.02 * walk);  // bow-legged under the load
      foot.rotation.z = -thigh.rotation.z;
      thigh.rotation.y = -sg * 0.10;                  // feet turned out
    }

    // The hips fall twice per stride, as the legs open, and are highest at
    // mid-stance. This is the wave that best follows what the legs can reach,
    // measured off the soles themselves at seven speeds; it runs a little low,
    // and plant() bends the knees by whatever is left over.
    const w3 = walk * walk * walk;
    rig.position.y = -0.004 - walk * (0.010 + 0.030 * walk) - 0.048 * w3
      + (0.0425 * w3 - 0.003) * Math.cos(gait * 2) - 0.0175 * walk * Math.sin(gait * 2);
    rig.rotation.z = swing * 0.055 * heavy + Math.sin(clock * 0.7) * 0.018 * (1 - walk);
    plant(limbs[0]); plant(limbs[1]);

    // ------------------------------------------------------------ trunk
    // Forward hunch, shared between three joints so the back BENDS over; deeper
    // with anger, deeper again at speed.
    const lean = -(LEAN_IDLE + LEAN_ANGER * anger + 0.09 * walk + 0.07 * prox);
    stoop = lean;
    // It looks around while it hunts, and stops looking around once it has you.
    // The chest goes first and the hips follow: the head leads, and this is it.
    const look = Math.sin(clock * 0.43) * 0.10 * (1 - 0.85 * prox);
    const twist = swing * 0.10 * heavy;              // shoulders against the hips
    const breath = Math.sin(breathPhase);
    const hips = B('hips'), spine = B('spine'), chest = B('chest'), ribs = B('ribs'), belly = B('belly');
    hips.rotation.set(lean * 0.42, look * 0.25 - twist * 0.5, -swing * 0.012 * heavy);
    spine.rotation.set(lean * 0.30, look * 0.35 + twist * 0.7, -swing * 0.014 * heavy);
    chest.rotation.set(lean * 0.28 - 0.012 * breath, look * 0.55 + twist * 0.8, -swing * 0.012 * heavy);

    // Breathing: chest and flanks, not height. Fast and shallow when it is
    // angry and close. Rage swells it as well, and stays.
    const amp = 0.010 + 0.016 * anger;
    const swell = 0.055 * anger;
    ribs.scale.set(1 + swell + breath * amp, 1 + swell * 0.5 + breath * amp * 0.3, 1 + swell * 1.1 + breath * amp * 1.4);

    // The gut: three uncoupled springs dragged by what the skeleton under it is
    // doing. Stiff enough to stay a stomach, loose enough to arrive late.
    if (step > 0) {
      const K = 210, D = 9.5;
      const ax = rig.rotation.z * 1.7, ay = rig.position.y, az = lean * 0.5;
      const n = Math.max(1, Math.ceil(step / 0.012)), h = step / n;
      const vyIn = (ay - gut.lastY) / step, vxIn = (ax - gut.lastX) / step, vzIn = (az - gut.lastZ) / step;
      gut.lastY = ay; gut.lastX = ax; gut.lastZ = az;
      for (let i = 0; i < n; i++) {
        gut.vy += (-K * gut.y - D * (gut.vy + vyIn * 0.62)) * h; gut.y += gut.vy * h;
        gut.vx += (-K * gut.x - D * (gut.vx + vxIn * 0.40)) * h; gut.x += gut.vx * h;
        gut.vz += (-K * gut.z - D * (gut.vz + vzIn * 0.30)) * h; gut.z += gut.vz * h;
      }
      gut.y = clampAbs(gut.y, 0.055); gut.x = clampAbs(gut.x, 0.045); gut.z = clampAbs(gut.z, 0.04);
    }
    belly.position.set(gut.x, bindAt.belly[1] - bindAt.spine[1] + gut.y, bindAt.belly[2] - bindAt.spine[2] + gut.z);
    const heave = Math.sin(breathPhase - 0.7) * amp;
    belly.scale.set(1 + swell * 0.5 + heave * 0.6, 1, 1 + swell * 0.6 + heave * 1.5);
    belly.rotation.x = gut.y * 1.4;

    // ------------------------------------------------------------- arms
    // They counter-swing while it walks, flare off the ribs as it swells, and
    // abandon the swing entirely to reach when it is nearly on top of you.
    const reach = smoothstep(0.45, 0.90, prox);
    const armAmp = 0.24 + 0.20 * walk;
    const flare = 0.20 + 0.27 * anger;               // nearer than this they are inside him
    const hunch = 0.065 * anger + 0.014 * breath;
    const grab = 0.5 + 0.5 * Math.sin(clock * 5.5);
    for (let i = 0; i < 2; i++) {
      const J = limbs[i], sg = J.sg;
      const sw = sg * swing;                         // against the leg on its own side
      const clav = J.clav, arm = J.arm, fore = J.fore, hand = J.hand;
      // Shoulders ride up into the hunch, and roll with the stride.
      clav.position.y = 2.98 - bindAt.chest[1] + hunch;
      clav.position.z = 0.05 - bindAt.chest[2] - 0.05 * anger - 0.02 * reach;
      clav.rotation.set(0, sg * (0.10 * anger + 0.06 * reach) + sw * 0.05 * heavy, sg * (0.05 * anger + 0.02 * breath));
      arm.rotation.x = lerp(sw * armAmp - lean * 0.55, 0.86 + 0.10 * sw, reach);
      arm.rotation.z = sg * lerp(flare, 0.30, reach);
      arm.rotation.y = sg * lerp(-0.10, 0.10, reach);        // hands go past the face, not across it
      // Elbows bend FORWARD, more as the arm comes through.
      fore.rotation.x = lerp(0.24 + Math.max(0, sw) * 0.26 * heavy + 0.24 * anger, 0.52 + 0.10 * grab, reach);
      hand.rotation.x = lerp(0.05 - 0.10 * sw, -0.10, reach);
      hand.rotation.z = sg * lerp(-0.06, 0.12, reach);
      // Hands hang half curled; rage hooks them, and reaching opens them.
      // Curl is about the arm's own front-back axis, toward the palm.
      const curl = lerp(0.18 + 0.42 * anger + 0.05 * wander(clock * 0.9, sg), 0.10 + 0.30 * grab, reach);
      J.fing.rotation.z = sg * -curl;
      J.tip.rotation.z = sg * -(curl * 0.9 + 0.12);
      J.thumb.rotation.set(0.10 + 0.25 * reach, 0, sg * -(0.10 + 0.25 * anger * (1 - reach)));
    }

    // ------------------------------------------------------------- swim
    // Layered OVER the finished land pose rather than branching around it, so
    // at swim 0 every line below is an identity and the walk is untouched, and
    // a creature half in the shallows is genuinely half way between the two.
    swimAmt = damp(swimAmt, clamp01(num(o.swim, 0)), 5, step);
    group.userData.portraitDrop = 0;
    if (swimAmt > 0.001) {
      const k = swimAmt;
      const stroke = TAU * (SWIM_RATE + gaitSpeed * SWIM_RATE_PER_SPEED) * step;
      swimPhase = (swimPhase + stroke) % TAU;
      group.userData.stroke = swimPhase / TAU;       // the water splashes with him: world/wakes.js
      // A phase of its own: 1.7 times a phase that wraps is a kick that jumps.
      kickPhase = (kickPhase + stroke * KICK_PER_STROKE) % TAU;
      const sw = Math.sin(swimPhase);
      const sw2 = Math.sin(kickPhase);

      // Sink, and lose the footfall bob: there are no footfalls out here.
      rig.position.y = lerp(rig.position.y, -SWIM_SINK, k);
      // Published for the portrait camera, which frames off THIS group and so
      // cannot see a drop that happens one node below it. Without this the
      // portrait keeps aiming at where the chest used to be and shows a black
      // rectangle with a shoulder in the corner.
      group.userData.portraitDrop = -rig.position.y;
      rig.rotation.z = lerp(rig.rotation.z, sw * 0.12, k);

      for (let i = 0; i < 2; i++) {
        const J = limbs[i], sg = J.sg;
        // A big overarm haul, the two arms half a cycle apart: up out of the
        // water behind, over, reaching ahead, and dragged down past the hip.
        const ph = swimPhase + (sg > 0 ? Math.PI : 0);
        const over = 1.25 + 1.35 * Math.sin(ph);          // -0.1 at the hip .. 2.6 overhead
        const rec = Math.max(0, Math.cos(ph));            // recovering, clear of the water
        const arm = J.arm, fore = J.fore;
        arm.rotation.x = lerp(arm.rotation.x, over, k);
        arm.rotation.z = lerp(arm.rotation.z, sg * (0.42 + 0.50 * rec), k);
        arm.rotation.y = lerp(arm.rotation.y, 0, k);
        fore.rotation.x = lerp(fore.rotation.x, 0.25 + 0.75 * rec, k);
        J.hand.rotation.x = lerp(J.hand.rotation.x, 0.15 - 0.35 * rec, k);
        J.fing.rotation.z = lerp(J.fing.rotation.z, sg * -0.16, k);
        J.tip.rotation.z = lerp(J.tip.rotation.z, sg * -0.16, k);
        J.clav.rotation.z += sg * 0.16 * Math.max(0, Math.sin(ph)) * k;

        // A slow flutter underneath. Most of it is below the waterline and
        // unseen, but the part that breaks the surface is what says the legs are
        // working.
        const l = -sg * sw2;
        J.thigh.rotation.x = lerp(J.thigh.rotation.x, l * 0.26, k);
        J.shin.rotation.x = lerp(J.shin.rotation.x, -0.22 - Math.max(0, -l) * 0.30, k);
        J.foot.rotation.x = lerp(J.foot.rotation.x, -0.7, k);
      }

      // Leaning into the water, and rolling with the stroke.
      const sl = -(LEAN_IDLE + 0.34 + LEAN_ANGER * anger);
      hips.rotation.x = lerp(hips.rotation.x, sl * 0.45, k);
      spine.rotation.x = lerp(spine.rotation.x, sl * 0.30, k);
      chest.rotation.x = lerp(chest.rotation.x, sl * 0.25, k);
      hips.rotation.z = lerp(hips.rotation.z, -sw * 0.08, k);
      chest.rotation.y = lerp(chest.rotation.y, sw * 0.16, k);
    }

    // ------------------------------------------------------------- [ice]
    // And over all of that, his feet going from under him: monsterSlip.js.
    const sat = onIce.update(step, num(o.slip, 0), num(o.sit, 0), num(o.bonk, 0));
    daze = onIce.daze; wince = onIce.wince;
    if (sat > 0.01) group.userData.portraitDrop = -rig.position.y;

    // It comes out of a lake soaked and dries over about half a minute.
    wet = swimAmt > 0.02 ? damp(wet, 1, 3.5, step) : damp(wet, 0, 0.09, step);
    sweat = damp(sweat, clamp01(0.10 + 0.85 * smoothstep(0.10, 0.90, anger)), 0.8, step);

    updateGaze(step, o);
    applyExpression();
  }

  const onIce = createSlip(limbs, B, rig, plant);

  /** A fresh run: dry, calm, upright and looking ahead. Everything that eases
   *  or remembers goes back to where it started, or he turns up at the far end
   *  of the next run still dripping from the lake he caught you in. */
  function reset() {
    anger = mouthOpen = lastProx = 0;
    gaitSpeed = swimAmt = wet = 0;
    onIce.reset();
    sweat = 0.1;
    gaze.yaw = gaze.pitch = gaze.toYaw = gaze.toPitch = gaze.next = gaze.away = 0;
    blink.t = 1; blink.next = 2.0;
    gut.x = gut.y = gut.z = gut.vx = gut.vy = gut.vz = 0;
    update(0, EMPTY_OPTS);
    gut.lastX = rig.rotation.z * 1.7; gut.lastY = rig.position.y; gut.lastZ = stoop * 0.5;
  }

  /** Release everything this rig owns. The caller still removes `group`. */
  function dispose() {
    for (let i = 0; i < geometries.length; i++) geometries[i].dispose();
    geometries.length = 0;
    skeleton.dispose();
    mats.dispose();
  }

  // Land on the calm pose before the first frame.
  reset();

  return { group, height: HEIGHT, setAnger, setMouthOpen, update, reset, dispose };
}

const clampAbs = (v, m) => (v < -m ? -m : v > m ? m : v);

export default buildFace;
