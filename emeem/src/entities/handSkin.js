import { bakeSkinMaps, patchSkinShader, NAIL_UV } from './handSkinMaps.js';

/**
 * entities/handSkin.js
 *
 * The flesh. hand.js decides where every fingertip and the body should be this
 * frame; this module owns a real, skinned human hand and bends it there.
 *
 * WHY THE CHAIN IS SOLVED AGAIN HERE, rather than copied off the capsules.
 * The capsule puppet has two equal bones per finger and hips spread to look
 * right as pipes. A human finger has three phalanges in the proportion
 * 1 : 0.58 : 0.35, hanging from knuckles that sit where the mesh says they do.
 * Dragging the mesh onto the pipes stretches the palm by a third and turns the
 * knuckles inside out. So the two share the thing that matters - the TARGETS,
 * the gait, the pinch, the squash - and each solves its own bones to reach them.
 *
 * RETARGETING. Everything is a delta from the bind pose, never a tuned Euler:
 *   - each phalanx gets a rest frame: -Z along the bone (joint to next joint),
 *     X on the finger's hinge. One hinge per finger, shared by every phalanx,
 *     in rest AND in pose. That sharing is what makes candy-wrapper twist
 *     impossible: there is no rotation about the bone between two phalanges
 *     because there is no axis on which one could differ.
 *   - `delta = posedFrame * restFrame^-1` rotates model space into the pose, and
 *     the bone's own matrix is delta applied to its bind matrix.
 */

// ------------------------------------------------------------------ scale ---
/**
 * Model metres to game metres. The mesh is a life-size 0.21m hand; the capsule
 * puppet it replaces is about 1.5m from cuff to fingertip. Matched on the
 * silhouette from the chase camera, not on any one bone.
 */
const SCALE = 9.0;

/** Bind-space point that sits at the rig's palm pivot: the middle of the palm. */
const PALM_X = 0.030;
const PALM_Y = 0.004;
const PALM_Z = 0.012;

/**
 * Light the hand carries with it, as a fraction of its own colour. At the last
 * threat tiers the forest is all but black, and a correctly lit hand standing in
 * a tree's shadow there is not dim, it is GONE: the player cannot see what they
 * are steering. By day it is hardly there in the sun, and in the shade it is what
 * keeps the skin alive: lit by blue sky alone it goes the grey of a cadaver.
 */
const FLOOR_DAY = 0.10;
const FLOOR_DREAD = 0.15;

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** Joint names per finger, root first. The thumb has no intermediate phalanx. */
const CHAIN = {
  thumb: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
};
for (let i = 1; i < 5; i++) {
  const f = FINGERS[i] + '-finger-';
  CHAIN[FINGERS[i]] = [f + 'phalanx-proximal', f + 'phalanx-intermediate', f + 'phalanx-distal', f + 'tip'];
}

/**
 * DIP angle as a fraction of PIP angle. The two share a tendon, so a free finger
 * bends them together at about 0.6. Put weight on the fingertip and the ground
 * pushes the last joint back out straight - that is what turns the PAD to the
 * floor instead of the nail - so a planted finger uses a much smaller ratio.
 */
const DIP_FREE = 0.62;
const DIP_PLANTED = 0.0;
/** And a loaded pad rolls the last joint past straight, the other way. Radians. */
const DIP_PRESS = 0.36;
/** The thumb's two joints share a bend more evenly, and it presses less. */
const THUMB_FREE = 1.0;
const THUMB_PLANTED = 0.62;
const THUMB_PRESS = 0.0;

const MAX_BEND = 2.05;      // radians at the middle joint: a finger folded shut
/** The last fraction of a finger's length it approaches but never quite reaches. */
const SOFT_REACH = 0.02;
const DEG = Math.PI / 180;

/** Closed-fist joint angles, radians: knuckle, middle joint, last joint. */
const FIST_MCP = 78 * DEG;
const FIST_PIP = 100 * DEG;
const FIST_DIP = 58 * DEG;

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

// ------------------------------------------------------------- subdivision ---
/**
 * One round of Loop subdivision, done once at load.
 *
 * The source is 2,300 triangles and its fingertips are cut like gems, which is
 * plainly visible as corners on a phone. A round of Loop quadruples that to
 * about 9,000 and, unlike a plain midpoint split, actually rounds them.
 *
 * Positions and skin weights run through the smoothing masks on a WELDED copy
 * of the mesh (the file splits vertices along its UV seam and would tear
 * there); UVs are carried per wedge and simply averaged along edges.
 */
function subdivide(src, jointCount) {
  const P = src.attributes.position;
  const UV = src.attributes.uv;
  const J = src.attributes.skinIndex;
  const W = src.attributes.skinWeight;
  const IX = src.index;

  // Weld by position.
  const weld = new Int32Array(P.count);
  const keyOf = new Map();
  let vn = 0;
  for (let i = 0; i < P.count; i++) {
    const k = `${Math.round(P.getX(i) * 1e6)},${Math.round(P.getY(i) * 1e6)},${Math.round(P.getZ(i) * 1e6)}`;
    let v = keyOf.get(k);
    if (v === undefined) { v = vn++; keyOf.set(k, v); }
    weld[i] = v;
  }
  // xyz followed by a dense weight row, so one loop smooths the lot.
  const D = 3 + jointCount;
  const vert = new Float32Array(vn * D);
  for (let i = 0; i < P.count; i++) {
    const o = weld[i] * D;
    vert[o] = P.getX(i); vert[o + 1] = P.getY(i); vert[o + 2] = P.getZ(i);
    for (let k = 3; k < D; k++) vert[o + k] = 0;
    for (let k = 0; k < 4; k++) {
      const w = W.getComponent(i, k);
      if (w > 0) vert[o + 3 + J.getComponent(i, k)] += w;
    }
  }

  const triN = IX.count / 3;
  // Edges, keyed on the welded pair. `opp` collects the vertices facing it.
  const edgeId = new Map();
  const edges = [];
  const edgeOf = (a, b) => {
    const k = a < b ? a * vn + b : b * vn + a;
    let e = edgeId.get(k);
    if (e === undefined) {
      e = edges.length;
      edgeId.set(k, e);
      edges.push({ a: Math.min(a, b), b: Math.max(a, b), opp: [] });
    }
    return e;
  };
  for (let t = 0; t < triN; t++) {
    const a = weld[IX.getX(t * 3)];
    const b = weld[IX.getX(t * 3 + 1)];
    const c = weld[IX.getX(t * 3 + 2)];
    edges[edgeOf(a, b)].opp.push(c);
    edges[edgeOf(b, c)].opp.push(a);
    edges[edgeOf(c, a)].opp.push(b);
  }

  const ring = Array.from({ length: vn }, () => []);
  const rim = Array.from({ length: vn }, () => []);
  for (const e of edges) {
    ring[e.a].push(e.b); ring[e.b].push(e.a);
    if (e.opp.length === 1) { rim[e.a].push(e.b); rim[e.b].push(e.a); }
  }

  const out = new Float32Array((vn + edges.length) * D);
  for (let v = 0; v < vn; v++) {
    const o = v * D;
    if (rim[v].length === 2) {                 // the open wrist edge
      const p = rim[v][0] * D;
      const q = rim[v][1] * D;
      for (let k = 0; k < D; k++) out[o + k] = vert[o + k] * 0.75 + (vert[p + k] + vert[q + k]) * 0.125;
      continue;
    }
    const n = ring[v].length || 1;
    const c = 0.375 + 0.25 * Math.cos((2 * Math.PI) / n);
    const beta = (0.625 - c * c) / n;
    for (let k = 0; k < D; k++) out[o + k] = vert[o + k] * (1 - n * beta);
    for (const r of ring[v]) {
      const p = r * D;
      for (let k = 0; k < D; k++) out[o + k] += vert[p + k] * beta;
    }
  }
  for (let e = 0; e < edges.length; e++) {
    const o = (vn + e) * D;
    const a = edges[e].a * D;
    const b = edges[e].b * D;
    if (edges[e].opp.length === 2) {
      const c = edges[e].opp[0] * D;
      const d = edges[e].opp[1] * D;
      for (let k = 0; k < D; k++) out[o + k] = (vert[a + k] + vert[b + k]) * 0.375 + (vert[c + k] + vert[d + k]) * 0.125;
    } else {
      for (let k = 0; k < D; k++) out[o + k] = (vert[a + k] + vert[b + k]) * 0.5;
    }
  }

  // Wedges: every original corner vertex, plus one per distinct UV edge.
  const wedgeWeld = [];
  const uv = [];
  for (let i = 0; i < P.count; i++) { wedgeWeld.push(weld[i]); uv.push(UV.getX(i), UV.getY(i)); }
  const mid = new Map();
  const midOf = (i, j) => {
    const k = i < j ? i * P.count + j : j * P.count + i;
    let m = mid.get(k);
    if (m === undefined) {
      m = wedgeWeld.length;
      mid.set(k, m);
      wedgeWeld.push(vn + edgeOf(weld[i], weld[j]));
      uv.push((UV.getX(i) + UV.getX(j)) / 2, (UV.getY(i) + UV.getY(j)) / 2);
    }
    return m;
  };
  const index = [];
  for (let t = 0; t < triN; t++) {
    const a = IX.getX(t * 3);
    const b = IX.getX(t * 3 + 1);
    const c = IX.getX(t * 3 + 2);
    const ab = midOf(a, b);
    const bc = midOf(b, c);
    const ca = midOf(c, a);
    index.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return { count: vn + edges.length, D, data: out, wedgeWeld, uv, index };
}

/**
 * Takes off the end of the arm: the last centimetre of forearm, and the flat fan
 * the file closes it with. All of it is inside the sleeve, the forearm is longer
 * than the sleeve is, and the fan's corner of the unwrap is where the nails go.
 */
const ARM_END = 0.0665;
function trimWrist(T, geo) {
  const UV = geo.attributes.uv;
  const PO = geo.attributes.position;
  const ix = geo.index;
  const inCap = (i) => (UV.getX(i) < 0.36 && UV.getY(i) < 0.30) || PO.getY(i) > ARM_END;
  const keep = [];
  for (let t = 0; t < ix.count; t += 3) {
    const a = ix.getX(t);
    const b = ix.getX(t + 1);
    const c = ix.getX(t + 2);
    if (!(inCap(a) && inCap(b) && inCap(c))) keep.push(a, b, c);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', geo.attributes.position);
  g.setAttribute('uv', UV);
  g.setAttribute('skinIndex', geo.attributes.skinIndex);
  g.setAttribute('skinWeight', geo.attributes.skinWeight);
  g.setIndex(keep);
  return g;
}

// ------------------------------------------------------------------- build ---
/**
 * @param {object} T     the THREE namespace
 * @param {object} gltf  the parsed hand.glb
 * @param {object} o     { U, palette }: collision-capsule scale, CONFIG.palette
 * @returns the drawn hand, or null if the file is not the hand we know
 */
export function createHandSkin(T, gltf, o) {
  let source = null;
  gltf.scene.traverse((n) => { if (!source && n.isSkinnedMesh) source = n; });
  if (!source) return null;

  const S = SCALE * o.U;

  // ---- bind pose: joint positions and hinge axes, straight off the file
  const jointIx = {};
  const rest = [];
  const axisX = [];
  {
    const m = new T.Matrix4();
    const q = new T.Quaternion();
    const s = new T.Vector3();
    source.skeleton.bones.forEach((b, i) => {
      m.copy(source.skeleton.boneInverses[i]).invert();
      const p = new T.Vector3();
      m.decompose(p, q, s);
      jointIx[b.name] = i;
      rest.push(p);
      axisX.push(new T.Vector3(1, 0, 0).applyQuaternion(q));
    });
  }
  for (const f of FINGERS) for (const j of CHAIN[f]) if (jointIx[j] === undefined) return null;
  if (jointIx.wrist === undefined) return null;
  const JN = rest.length;

  // ---- geometry
  const sub = subdivide(trimWrist(T, source.geometry), JN);
  const { D, data } = sub;

  // ---- fingers
  const X = new T.Vector3();
  const Y = new T.Vector3();
  const Z = new T.Vector3();
  const v = new T.Vector3();
  const basis = new T.Matrix4();
  /** Frame with -Z down `dir` and X as near `hinge` as that allows. */
  const frameOf = (dir, hinge) => {
    Z.copy(dir).negate().normalize();
    X.copy(hinge).addScaledVector(Z, -hinge.dot(Z)).normalize();
    Y.crossVectors(Z, X);
    basis.makeBasis(X, Y, Z);
    return new T.Quaternion().setFromRotationMatrix(basis);
  };

  const helpers = [];
  const fingers = FINGERS.map((id, fi) => {
    const ix = CHAIN[id].map((n) => jointIx[n]);
    const [a, b, c, tip] = ix.map((i) => rest[i]);
    const hinge = new T.Vector3().add(axisX[ix[1]]).add(axisX[ix[2]]).normalize();

    // The fingertip as a ball: where it is and how fat it is, measured off the
    // mesh. Planting the ball's underside on the floor plants the finger there
    // whatever angle it arrives at, with no per-pose fudge.
    const axis = v.copy(tip).sub(c).normalize().clone();
    const q = frameOf(axis, hinge);
    const dorsal = new T.Vector3(0, 1, 0).applyQuaternion(q);
    const sideways = new T.Vector3(1, 0, 0).applyQuaternion(q);
    let far = 0;
    for (let k = 0; k < sub.count; k++) {
      const w = data[k * D + 3 + ix[2]] + data[k * D + 3 + ix[3]];
      if (w < 0.6) continue;
      v.fromArray(data, k * D).sub(tip);
      far = Math.max(far, v.dot(axis));
    }
    let up = 0;
    let down = 0;
    for (let k = 0; k < sub.count; k++) {
      const w = data[k * D + 3 + ix[2]] + data[k * D + 3 + ix[3]];
      if (w < 0.6) continue;
      v.fromArray(data, k * D).sub(tip);
      if (Math.abs(v.dot(axis) - far * 0.35) > 0.0035) continue;
      up = Math.max(up, v.dot(dorsal));
      down = Math.max(down, -v.dot(dorsal));
    }
    const pad = (up + down) * 0.5;
    const end = tip.clone().addScaledVector(axis, far - pad).addScaledVector(dorsal, (up - down) * 0.5);

    const seg = [b.clone().sub(a), c.clone().sub(b), end.clone().sub(c)];
    const f = {
      id,
      joints: ix,
      len: seg.map((d) => d.length() * S),
      pad: pad * S,
      hinge,
      far,
      axis,
      dorsal,
      sideways,
      end,
      tipJoint: tip,
      invRest: seg.map((d) => frameOf(d, hinge).invert()),
      chordRest: frameOf(end.clone().sub(a), hinge),
      hip: new T.Vector3(),
      bend: 0,
      load: 0,
      // what the pose wrote last, for diagnostics and the nails
      delta: [new T.Quaternion(), new T.Quaternion(), new T.Quaternion()],
      helper: [],
    };
    f.reach = f.len[0] + f.len[1] + f.len[2];

    // KNUCKLE HELPERS. Linear blending averages two rotated copies of a vertex,
    // so at a joint bent 90 degrees the skin over it sinks by 30% - the knuckle
    // caves in exactly where a real one stands proud. One extra bone per joint,
    // turned half way, takes the vertices that were sharing two bones and
    // carries them round at full radius.
    const root = fi === 0 ? jointIx.wrist : jointIx[id + '-finger-metacarpal'];
    const pairs = [[root, ix[0]], [ix[0], ix[1]], [ix[1], ix[2]]];
    pairs.forEach(([pa, ch], k) => {
      f.helper.push(JN + helpers.length);
      helpers.push({ pa, ch, at: rest[ch], f, k });
    });
    return f;
  });
  const BN = JN + helpers.length;

  // ---- skin weights: hand each joint's shared vertices to its helper
  const weights = new Float32Array(sub.count * BN);
  for (let k = 0; k < sub.count; k++) {
    for (let j = 0; j < JN; j++) weights[k * BN + j] = data[k * D + 3 + j];
    // the tip joint never moves relative to the last phalanx: fold it in
    for (const f of fingers) {
      weights[k * BN + f.joints[2]] += weights[k * BN + f.joints[3]];
      weights[k * BN + f.joints[3]] = 0;
    }
    for (let h = 0; h < helpers.length; h++) {
      const wa = weights[k * BN + helpers[h].pa];
      const wb = weights[k * BN + helpers[h].ch];
      const m = Math.min(wa, wb);
      if (m <= 0) continue;
      weights[k * BN + helpers[h].pa] -= m;
      weights[k * BN + helpers[h].ch] -= m;
      weights[k * BN + JN + h] += m * 2;
    }
  }

  const region = regionsOf(sub, fingers, jointIx);
  const nails = buildNails(T, sub, fingers, region);
  const geo = buildGeometry(T, sub, weights, BN, nails);
  for (let t = 0; t < nails.index.length; t += 3) region.push(5);

  // ---- the skeleton. Bind matrices are pure translations: a bone's rotation is
  // then exactly the model-to-rig delta, which is the only thing we compute.
  //
  // The bones are NOT in the scene graph. Their `matrixWorld` is written straight
  // from the pose, in the rig's own space, and the mesh is bound detached, so the
  // rig's transform reaches the shader through the model matrix like any other
  // object's. Hung in the scene they would carry the hand's world position into
  // the bone texture, which is 32 bit: twenty kilometres into a run the fingers
  // would be shivering by millimetres. It also saves walking forty extra nodes.
  const bones = [];
  const inverses = [];
  const bindAt = [];
  for (let j = 0; j < BN; j++) {
    bones.push(new T.Bone());
    const p = j < JN ? rest[j] : helpers[j - JN].at;
    bindAt.push(p);
    inverses.push(new T.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  }

  const maps = bakeSkinMaps(T, geo, { fingers, rest, jointIx, palette: o.palette, region });
  const mat = new T.MeshStandardMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.surfaceMap,
    metalness: 0,
    roughness: 1,
    // See `setDread`: the same picture again, as light.
    emissive: 0xffe0cc,
    emissiveMap: maps.map,
    emissiveIntensity: FLOOR_DAY,
  });
  patchSkinShader(T, mat, maps);

  const mesh = new T.SkinnedMesh(geo, mat);
  mesh.name = 'hand-skin';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // It is the player: it is never off screen, and a skinned bounding sphere
  // would have to be recomputed every frame to say so.
  mesh.frustumCulled = false;

  const cuff = buildCuff(T, rest[jointIx.wrist]);
  cuff.matrixAutoUpdate = false;

  const object = new T.Group();
  object.name = 'hand-flesh';
  object.add(cuff);
  object.add(mesh);
  mesh.bindMode = T.DetachedBindMode;
  mesh.bind(new T.Skeleton(bones, inverses), new T.Matrix4());

  // ------------------------------------------------------------------- pose
  const C0 = new T.Vector3(PALM_X, PALM_Y, PALM_Z);
  // Model to rig: back of the hand +X -> +Y, fingers -Y -> -Z, thumb -Z -> -X.
  const toRig = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
    new T.Vector3(0, 1, 0), new T.Vector3(0, 0, 1), new T.Vector3(1, 0, 0),
  ));
  const palmQ = new T.Quaternion();
  const palmP = new T.Vector3();
  const wristQ = new T.Quaternion();
  const one = new T.Vector3(S, S, S);
  const AX = new T.Vector3(1, 0, 0);
  const FWD = new T.Vector3(0, 0, -1);
  const q0 = new T.Quaternion();
  const q1 = new T.Quaternion();
  const q2 = new T.Quaternion();
  const chord = new T.Vector3();
  const dir = new T.Vector3();
  const at = new T.Vector3();
  const e0 = new T.Euler();

  /** Bind-space point -> rig space, on the palm. */
  const onPalm = (out, p) => out.copy(p).sub(C0).multiplyScalar(S).applyQuaternion(palmQ).add(palmP);

  /**
   * Places the palm. Call before the fingers: it is what their roots hang off.
   * @param {number} x      rig position of the palm's middle
   * @param {number} y
   * @param {number} z
   * @param {number} pitch  knuckles up, radians
   * @param {number} roll   thumb side down, radians
   * @param {number} wrist  wrist extension: tips the cuff up, radians
   * @param {number} sway   sideways wrist lag, radians
   */
  function posePalm(x, y, z, pitch, roll, wrist, sway) {
    // Roll about the forearm first, then pitch the lot: 'YXZ' reads right to left.
    e0.set(pitch, 0, roll, 'YXZ');
    q2.setFromEuler(e0);
    palmQ.copy(q2).multiply(toRig);
    palmP.set(x, y, z);
    for (let j = 0; j < JN; j++) {
      onPalm(at, bindAt[j]);
      bones[j].matrixWorld.compose(at, palmQ, one);
    }
    e0.set(-wrist, sway, 0, 'YXZ');
    wristQ.copy(q2).multiply(q1.setFromEuler(e0)).multiply(toRig);
    const w = jointIx.wrist;
    onPalm(at, bindAt[w]);
    bones[w].matrixWorld.compose(at, wristQ, one);
    cuff.matrix.copy(bones[w].matrixWorld);
    for (let i = 0; i < 5; i++) onPalm(fingers[i].hip, bindAt[fingers[i].joints[0]]);
  }

  /** Distance from knuckle to fingertip with the middle joint bent by t. */
  function chordAt(f, t, ratio, press) {
    const u = t * (1 + ratio) - press;
    const x = f.len[0] + f.len[1] * Math.cos(t) + f.len[2] * Math.cos(u);
    const y = f.len[1] * Math.sin(t) + f.len[2] * Math.sin(u);
    return Math.sqrt(x * x + y * y);
  }

  /**
   * Bends one finger so the middle of its pad ball lands on `target`.
   *
   * @param {number} i       0 thumb .. 4 pinky
   * @param {object} target  rig-space Vector3
   * @param {number} load    0 free .. 1 standing on it: straightens the last joint
   * @param {number} curl    0 = as solved, 1 = closed fist, posed by angle
   * @param {number} roll    extra turn about the finger's own line, radians
   */
  function poseFinger(i, target, load, curl, roll) {
    const f = fingers[i];
    chord.copy(target).sub(f.hip);
    let d = chord.length();
    if (d < 1e-4) { chord.set(0, -1, 0); d = 1e-4; } else chord.multiplyScalar(1 / d);

    // How far to fold. A pressed pad bends the last joint BACKWARDS, so the finger
    // is not at its longest with the middle joint straight but a little way into
    // the bend. Start the search from that point (small angles, so it has a closed
    // form). From there on, chord length falls steadily as the finger closes and a
    // dozen halvings pin it to a tenth of a degree. Searching from straight finds
    // two answers, and the finger snaps 15 degrees whenever it changes its mind.
    const ratio = f.free + (f.planted - f.free) * load;
    const press = f.press * load;
    const l0 = f.len[0];
    const l1 = f.len[1];
    const l2 = f.len[2];
    const r1 = 1 + ratio;
    let lo = Math.max(0.04, press * l2 * (l0 * r1 + l1 * ratio)
      / (l0 * l1 + l0 * l2 * r1 * r1 + l1 * l2 * ratio * ratio));
    let hi = MAX_BEND;
    // And ease into full stretch: the last few millimetres of reach cost ten
    // degrees of bend each, which on screen is a knee locking.
    const full = chordAt(f, lo, ratio, press);
    const give = full * SOFT_REACH;
    if (d > full - give) d = full - give * Math.exp((full - give - d) / give);
    if (d <= chordAt(f, hi, ratio, press)) lo = hi;
    for (let n = 0; n < 12 && hi - lo > 1e-3; n++) {
      const m = (lo + hi) * 0.5;
      if (chordAt(f, m, ratio, press) > d) lo = m; else hi = m;
    }
    let t1 = (lo + hi) * 0.5;
    let t2 = t1 * ratio - press;
    const u = t1 + t2;
    const lead = Math.atan2(f.len[1] * Math.sin(t1) + f.len[2] * Math.sin(u),
      f.len[0] + f.len[1] * Math.cos(t1) + f.len[2] * Math.cos(u));

    // Aim the chord. The reference is the finger half flexed, and from there the
    // SHORTEST rotation to the target: a finger has a ball joint at the knuckle
    // but cannot twist in it, and the shortest arc is the rotation with no twist.
    q0.copy(palmQ).multiply(f.chordRest).multiply(q1.setFromAxisAngle(AX, -f.ready));
    dir.copy(FWD).applyQuaternion(q0);
    q1.setFromUnitVectors(dir, chord).multiply(q0);
    if (roll) q1.multiply(q2.setFromAxisAngle(FWD, roll));
    q1.multiply(q2.setFromAxisAngle(AX, lead));

    if (curl > 0) {
      q0.copy(palmQ).multiply(f.chordRest)
        .multiply(q2.setFromAxisAngle(FWD, f.fistTwist))
        .multiply(q2.setFromAxisAngle(AX, -f.fist[0]));
      q1.slerp(q0, curl);
      t1 += (f.fist[1] - t1) * curl;
      t2 += (f.fist[2] - t2) * curl;
    }
    f.bend = t1;
    f.load = load;

    // Root to tip. q1 is the running frame of the phalanx being placed.
    at.copy(f.hip);
    for (let k = 0; k < 3; k++) {
      if (k) q1.multiply(q2.setFromAxisAngle(AX, -(k === 1 ? t1 : t2)));
      const dq = f.delta[k].copy(q1).multiply(f.invRest[k]);
      bones[f.joints[k]].matrixWorld.compose(at, dq, one);
      // the knuckle helper: half way between this bone and the one before it
      q0.copy(k ? f.delta[k - 1] : palmQ).slerp(dq, 0.5);
      bones[f.helper[k]].matrixWorld.compose(at, q0, one);
      dir.copy(FWD).applyQuaternion(q1);
      at.addScaledVector(dir, f.len[k]);
    }
  }

  /** @param {number} dread 0..1: how dark the world has gone. */
  function setDread(dread) {
    const k = FLOOR_DAY + (FLOOR_DREAD - FLOOR_DAY) * dread;
    mat.emissiveIntensity = k;
    cuff.material.emissiveIntensity = k;
  }

  for (let i = 0; i < 5; i++) {
    const f = fingers[i];
    f.free = i === 0 ? THUMB_FREE : DIP_FREE;
    f.planted = i === 0 ? THUMB_PLANTED : DIP_PLANTED;
    f.press = i === 0 ? THUMB_PRESS : DIP_PRESS;
    f.ready = i === 0 ? 0.35 : 0.85;
    f.fist = i === 0 ? [0.5, 0.6, 0.9] : [FIST_MCP, FIST_PIP, FIST_DIP];
    f.fistTwist = 0;
  }

  return {
    object, mesh, fingers, posePalm, poseFinger, setDread,
    pad: fingers.map((f) => f.pad),
    triangles: (geo.index.count + cuff.geometry.index.count) / 3,
  };
}

// ------------------------------------------------------------------- nails ---
/** Which finger each triangle belongs to, by who pulls on it hardest. */
function regionsOf(sub, fingers, jointIx) {
  const { D, data, index, wedgeWeld } = sub;
  const sets = fingers.map((f, i) => (i ? [jointIx[f.id + '-finger-metacarpal'], ...f.joints] : f.joints));
  const region = [];
  for (let t = 0; t < index.length; t += 3) {
    let best = 2;
    let bw = 0;
    for (let i = 0; i < 5; i++) {
      let w = 0;
      for (let k = 0; k < 3; k++) for (const j of sets[i]) w += data[wedgeWeld[index[t + k]] * D + 3 + j];
      if (w > bw) { bw = w; best = i; }
    }
    region.push(best);
  }
  return region;
}

/**
 * Fingernails, as five little plates laid on the skin.
 *
 * The model has none - its fingertips are bare - and a hand without nails reads
 * as a glove. Each plate is found by firing rays out from the middle of the
 * finger to the skin, so it follows whatever shape the finger is, and then held
 * STRAIGHT where the fingertip falls away under it, as a real nail is. Its root
 * and sides sink below the skin so there is an edge but never a gap.
 */
function buildNails(T, sub, fingers, region) {
  const ACROSS = 8;
  const ALONG = 7;
  const { D, data, index, wedgeWeld } = sub;
  const pos = [];
  const uv = [];
  const joint = [];
  const tris = [];
  const v0 = new T.Vector3();
  const v1 = new T.Vector3();
  const v2 = new T.Vector3();
  const o = new T.Vector3();
  const d = new T.Vector3();
  const hit = new T.Vector3();
  const ray = new T.Ray();
  const R = [];

  fingers.forEach((f, fi) => {
    const thumb = fi === 0;
    const long = (thumb ? 14.0 : fi === 4 ? 9.4 : 11.4) * 0.001;
    const half = (thumb ? 48 : 46) * DEG;
    const start = f.far - 0.0012 - long;
    const side = f.sideways;
    const near = [];
    for (let t = 0; t < index.length; t += 3) if (region[t / 3] === fi) near.push(t);

    /** Skin distance from the finger's axis at (angle, along). */
    const skinAt = (ang, along) => {
      o.copy(f.tipJoint).addScaledVector(f.axis, along);
      d.copy(f.dorsal).multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
      ray.set(o, d);
      let r = 0;
      for (const t of near) {
        v0.fromArray(data, wedgeWeld[index[t]] * D);
        v1.fromArray(data, wedgeWeld[index[t + 1]] * D);
        v2.fromArray(data, wedgeWeld[index[t + 2]] * D);
        if (ray.intersectTriangle(v0, v1, v2, false, hit)) r = Math.max(r, hit.distanceTo(o));
      }
      return r;
    };

    const base = pos.length / 3;
    for (let j = 0; j <= ALONG + 1; j++) {
      // The last row is the thickness of the free edge, folded down to the skin.
      const lip = j > ALONG;
      const t = Math.min(1, j / ALONG);
      for (let i = 0; i <= ACROSS; i++) {
        const s = (i / ACROSS) * 2 - 1;
        // Rounded at the cuticle, gently curved at the free edge.
        const inset = 1 - Math.sqrt(1 - s * s * 0.94);
        const along = start + long * (t < 0.5 ? t + inset * 0.30 * (1 - t * 2) : t - inset * 0.26 * (t * 2 - 1));
        const ang = s * half * (1 - 0.10 * (1 - t));
        const c = (j > ALONG ? ALONG : j) * (ACROSS + 1) + i;
        let r;
        if (lip) {
          r = R[c] - 0.0008;
        } else {
          r = skinAt(ang, along);
          // Rows past the middle carry on in the line of the ones before them.
          if (j >= 3) r = Math.max(r, R[c - ACROSS - 1] * 1.4 - R[c - 2 * (ACROSS + 1)] * 0.4 - 0.00022);
          R[c] = r;
          const rim = Math.max(Math.pow(Math.abs(s), 10), Math.pow(1 - t, 10));
          r += 0.00026 - rim * 0.0012;
        }
        o.copy(f.tipJoint).addScaledVector(f.axis, along);
        d.copy(f.dorsal).multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
        o.addScaledVector(d, r);
        pos.push(o.x, o.y, o.z);
        uv.push(NAIL_UV.u + NAIL_UV.w * i / ACROSS, NAIL_UV.v + NAIL_UV.h * (lip ? 1.05 : t));
        joint.push(f.joints[2]);
      }
    }
    const W = ACROSS + 1;
    for (let j = 0; j <= ALONG; j++) {
      for (let i = 0; i < ACROSS; i++) {
        const a = base + j * W + i;
        tris.push(a, a + 1, a + W, a + 1, a + W + 1, a + W);
      }
    }
  });
  return { pos, uv, joint, index: tris };
}

// -------------------------------------------------------------------- cuff ---
/**
 * The end of the arm: a white shirt cuff in a dark jacket sleeve, and the sleeve
 * is closed.
 *
 * The chase camera sits right behind this, so it is the nearest thing to the
 * player all game. It has to look tailored rather than cut, and it must never be
 * skin - a bare rounded stump is unpleasant whatever is done to it. The white
 * band also does a job: it splits skin from sleeve at any size and in any light.
 *
 * One lathe with an oval section, in the wrist bone's own space, so it needs no
 * skinning: it takes the wrist's matrix whole. Rows are [y, out, cloth]: distance
 * up the arm from the wrist joint and out from the wrist's oval, millimetres.
 */
const CUFF_ROWS = [
  // the shirt: turned in, over a rolled edge, back under the sleeve
  [3.0, -0.8, 0], [-3.4, 0.5, 0], [-4.4, 1.3, 0], [-3.6, 2.2, 0], [0.5, 2.5, 0], [6.0, 2.6, 0], [9.0, 2.7, 0],
  // the jacket: the same edge, heavier, then up to the closed end
  [9.0, 2.8, 1], [4.0, 3.5, 1], [2.9, 4.4, 1], [3.6, 5.3, 1], [7.0, 5.7, 1], [12.0, 5.9, 1], [18.0, 6.2, 1],
  // and the end of it, padded and drawn shut like the end of a bolster
  [21.0, 5.9, 1], [23.7, 4.5, 1], [25.6, 1.9, 1], [26.8, -2.3, 1], [27.5, -7.4, 1],
  [27.6, -12.6, 1], [27.2, -15.8, 2], [26.6, -17.8, 2], [26.3, -40, 2],
];
/** Shirt, jacket, and the gathered middle of the closed end. */
const CLOTH = [0xe9e6df, 0x3f465b, 0x3f465b];

function buildCuff(T, wrist) {
  const SEG = 32;
  // The wrist's own section, measured off the mesh where the cuff goes.
  const CX = 0.0385 - wrist.x;
  const CZ = 0.0102 - wrist.z;
  const RX = 0.0184;
  const RZ = 0.0262;
  const pos = [];
  const uv = [];
  const col = [];
  const index = [];
  const c = new T.Color();
  let v = 0;
  CUFF_ROWS.forEach(([y, out, cloth], j) => {
    if (j) v += Math.hypot(y - CUFF_ROWS[j - 1][0], out - CUFF_ROWS[j - 1][1]);
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const f = Math.max(0, 1 + (out * 0.001) / ((RX + RZ) * 0.5));
      // Cloth is never a perfect tube: a few slow folds, more of them in the
      // jacket than in the starched cuff.
      const fold = cloth === 1
        ? Math.sin(a * 3 + 0.6 + y * 0.05) * 0.55 + Math.sin(a * 5 + 2.1 - y * 0.09) * 0.35
        : cloth === 0 ? Math.sin(a * 2 + 1.0) * 0.18 : 0;
      const k = f > 0 ? 0.001 * fold : 0;
      pos.push(CX + ca * (RX * f + k), y * 0.001 + (cloth === 1 ? Math.sin(a * 2 + 0.4) * 0.0005 : 0), CZ + sa * (RZ * f + k));
      // Round the arm on the tube, flat across the closed end.
      if (cloth === 2) uv.push(ca * RX * f * 230, sa * RZ * f * 230);
      else uv.push((i / SEG) * 32, v * 0.23);
      c.setHex(CLOTH[cloth]);
      // the turn of each edge holds a little shadow
      const dark = (j === 0 || (cloth === 1 && j === 7)) ? 0.35 : cloth === 2 ? 0.85 : 1;
      col.push(c.r * dark, c.g * dark, c.b * dark);
    }
  });
  const W = SEG + 1;
  for (let j = 0; j + 1 < CUFF_ROWS.length; j++) {
    if (CUFF_ROWS[j][2] === 0 && CUFF_ROWS[j + 1][2] === 1) continue;   // hidden seam
    for (let i = 0; i < SEG; i++) {
      const a = j * W + i;
      index.push(a, a + W, a + 1, a + 1, a + W, a + W + 1);
    }
  }

  // Buttons: one pearl on the shirt, three horn ones on the jacket, on the
  // outside of the wrist where a tailor puts them.
  const button = (ang, y, out, r, hex) => {
    const f = 1 + (out * 0.001) / ((RX + RZ) * 0.5);
    const n = new T.Vector3(Math.cos(ang) / RX, 0, Math.sin(ang) / RZ).normalize();
    const t = new T.Vector3(-n.z, 0, n.x);
    const o = new T.Vector3(CX + Math.cos(ang) * RX * f, y * 0.001, CZ + Math.sin(ang) * RZ * f);
    c.setHex(hex);
    const base = pos.length / 3;
    const N = 10;
    const rings = [[0, 0.55], [0.62, 0.75], [0.80, 1.05], [1, 0.75], [1.02, -0.2]];
    for (const [rr, h] of rings) {
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2;
        pos.push(
          o.x + t.x * Math.cos(a) * r * rr * 0.001 + n.x * h * 0.001,
          o.y + Math.sin(a) * r * rr * 0.001,
          o.z + t.z * Math.cos(a) * r * rr * 0.001 + n.z * h * 0.001,
        );
        uv.push(0, 0);
        const d = rr < 0.3 ? 0.6 : 1;
        col.push(c.r * d, c.g * d, c.b * d);
      }
    }
    for (let j = 0; j + 1 < rings.length; j++) {
      for (let i = 0; i < N; i++) {
        const a = base + j * (N + 1) + i;
        index.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1);
      }
    }
  };
  const BUTTON_AT = 52 * DEG;
  button(BUTTON_AT, -0.5, 2.6, 1.9, 0xd9b45a);
  button(BUTTON_AT, 7.6, 5.8, 1.7, 0x120d0a);
  button(BUTTON_AT, 12.2, 6.0, 1.7, 0x120d0a);
  button(BUTTON_AT, 16.8, 6.2, 1.7, 0x120d0a);

  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // computeVertexNormals leaves a crease where the lathe closes on itself.
  const N = g.attributes.normal;
  for (let j = 0; j < CUFF_ROWS.length; j++) {
    const a = j * W;
    const b = a + SEG;
    const x = N.getX(a) + N.getX(b);
    const y = N.getY(a) + N.getY(b);
    const z = N.getZ(a) + N.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    N.setXYZ(a, x / l, y / l, z / l);
    N.setXYZ(b, x / l, y / l, z / l);
  }

  const mesh = new T.Mesh(g, new T.MeshStandardMaterial({
    vertexColors: true, roughness: 0.88, metalness: 0, normalMap: weave(T), normalScale: new T.Vector2(0.45, 0.45),
    emissive: CLOTH[1], emissiveIntensity: FLOOR_DAY,
  }));
  mesh.name = 'hand-cuff';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** A twill: threads over and under, one step along each row. Tiles. */
function weave(T) {
  const N = 64;
  const TH = 8;
  const h = (x, y) => {
    const cx = ((x % TH) + TH) % TH;
    const cy = ((y % TH) + TH) % TH;
    const over = ((Math.floor(x / TH) + Math.floor(y / TH)) % 4 + 4) % 4 < 2;
    const u = Math.sin(((over ? cy : cx) + 0.5) / TH * Math.PI);
    const w = Math.sin(((over ? cx : cy) + 0.5) / TH * Math.PI);
    return u * (0.55 + 0.45 * w);
  };
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      const k = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const o = (y * N + x) * 4;
      data[o] = Math.round((-dx * k * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round((-dy * k * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((k * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  const t = new T.DataTexture(data, N, N, T.RGBAFormat, T.UnsignedByteType);
  t.wrapS = T.RepeatWrapping;
  t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- geometry ---
function buildGeometry(T, sub, weights, BN, nails) {
  const m = sub.wedgeWeld.length;
  const n = m + nails.joint.length;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const si = new Uint8Array(n * 4);
  const sw = new Float32Array(n * 4);

  // Smooth normals on the welded mesh, so the UV seam does not light as a line.
  const wn = new Float32Array(sub.count * 3);
  const { D, data, index, wedgeWeld } = sub;
  for (let t = 0; t < index.length; t += 3) {
    const a = wedgeWeld[index[t]];
    const b = wedgeWeld[index[t + 1]];
    const c = wedgeWeld[index[t + 2]];
    const ax = data[a * D]; const ay = data[a * D + 1]; const az = data[a * D + 2];
    const ux = data[b * D] - ax; const uy = data[b * D + 1] - ay; const uz = data[b * D + 2] - az;
    const vx = data[c * D] - ax; const vy = data[c * D + 1] - ay; const vz = data[c * D + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const w of [a, b, c]) { wn[w * 3] += nx; wn[w * 3 + 1] += ny; wn[w * 3 + 2] += nz; }
  }

  // Four strongest influences per vertex, renormalised.
  const wi = new Uint8Array(sub.count * 4);
  const ww = new Float32Array(sub.count * 4);
  for (let k = 0; k < sub.count; k++) {
    let sum = 0;
    for (let s = 0; s < 4; s++) {
      let best = -1;
      let bw = 1e-4;
      for (let j = 0; j < BN; j++) {
        const w = weights[k * BN + j];
        if (w > bw) { bw = w; best = j; }
      }
      if (best < 0) break;
      wi[k * 4 + s] = best;
      ww[k * 4 + s] = bw;
      weights[k * BN + best] = 0;
      sum += bw;
    }
    for (let s = 0; s < 4; s++) ww[k * 4 + s] /= sum || 1;
    const l = Math.hypot(wn[k * 3], wn[k * 3 + 1], wn[k * 3 + 2]) || 1;
    for (let c = 0; c < 3; c++) wn[k * 3 + c] /= l;
  }

  for (let i = 0; i < m; i++) {
    const w = wedgeWeld[i];
    for (let c = 0; c < 3; c++) { pos[i * 3 + c] = data[w * D + c]; nor[i * 3 + c] = wn[w * 3 + c]; }
    for (let c = 0; c < 4; c++) { si[i * 4 + c] = wi[w * 4 + c]; sw[i * 4 + c] = ww[w * 4 + c]; }
  }

  // The nails ride on the end, stiffly, on the last bone of their finger.
  pos.set(nails.pos, m * 3);
  for (let i = 0; i < nails.joint.length; i++) {
    si[(m + i) * 4] = nails.joint[i];
    sw[(m + i) * 4] = 1;
  }
  for (const t of nails.index) index.push(m + t);
  faceNormals(pos, nor, nails.index, m);

  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.BufferAttribute(nor, 3));
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(sub.uv.concat(nails.uv)), 2));
  g.setAttribute('skinIndex', new T.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new T.BufferAttribute(sw, 4));
  g.setIndex(index);
  return g;
}

/** Smooth vertex normals for a stretch of the buffer that starts at `from`. */
function faceNormals(pos, nor, tris, from) {
  for (let t = 0; t < tris.length; t += 3) {
    const a = (from + tris[t]) * 3;
    const b = (from + tris[t + 1]) * 3;
    const c = (from + tris[t + 2]) * 3;
    const ux = pos[b] - pos[a]; const uy = pos[b + 1] - pos[a + 1]; const uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a]; const vy = pos[c + 1] - pos[a + 1]; const vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const w of [a, b, c]) { nor[w] += nx; nor[w + 1] += ny; nor[w + 2] += nz; }
  }
  for (let i = from * 3; i < nor.length; i += 3) {
    const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1;
    nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l;
  }
}
