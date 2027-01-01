import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * ONE ICE SKATE, old and looked after: brown leather gone pale where it has been
 * knocked, cream laces crossed six times and tied in a bow, and a steel runner that
 * curls up in front. It is built here out of a dozen rings and a few bars, and it is
 * as big as a finger needs it to be.
 *
 * It stands on the origin: the runner touches y = 0 under the ankle, the toe points at
 * -z, and the finger goes in from the top (INSIDE says how deep).
 *
 * aKind tells the material what a spot is: 0 leather, 1 steel, 2 lace.
 */
export const INSIDE = 0.225;
/** The boot stands this much higher than it is drawn below: on a small screen the steel is what says skate. */
const STEEL_UP = 0.075;

//              height  front  back   half the width
const RINGS = [
  [0.078, 0.226, 0.104, 0.068],
  [0.096, 0.238, 0.110, 0.076],
  [0.120, 0.232, 0.111, 0.079],
  [0.143, 0.205, 0.110, 0.079],
  [0.163, 0.162, 0.107, 0.077],
  [0.184, 0.126, 0.103, 0.075],
  [0.212, 0.106, 0.100, 0.075],
  [0.250, 0.098, 0.101, 0.077],
  [0.284, 0.099, 0.106, 0.081],
  [0.288, 0.114, 0.122, 0.095],
  [0.312, 0.120, 0.128, 0.100],
  [0.334, 0.108, 0.117, 0.090],
  [0.322, 0.088, 0.099, 0.071],
  [0.270, 0.080, 0.088, 0.063],
];
/** Where the leather is, this high up and this far round (0 is the toe). */
function onRing(r, a, out) {
  const c = Math.cos(a), s = Math.sin(a);
  const p = c > 0 ? 0.80 : 0.92;      // squarer than an ellipse at the toe
  const w = r[3] * (c > 0 ? 1 - 0.10 * c * c * (r[1] > 0.15 ? 1 : 0) : 1);
  out[0] = Math.sign(s) * Math.pow(Math.abs(s), p) * w;
  out[1] = r[0];
  out[2] = c > 0 ? -Math.pow(c, p) * r[1] : Math.pow(-c, 0.95) * r[2];
  return out;
}

const LEATHER = [0.235, 0.098, 0.040], DARK = [0.060, 0.032, 0.020], STEEL = [0.80, 0.83, 0.87], LACE = [0.74, 0.66, 0.50], LINING = [0.62, 0.53, 0.40];

function paint(g, color, kind) {
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3), k = new Float32Array(n).fill(kind);
  for (let i = 0; i < n; i++) c.set(color, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('aKind', new THREE.BufferAttribute(k, 1));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

function loft(rings, seg, color, kind, capped) {
  const pos = [], ix = [], v = [0, 0, 0];
  for (const r of rings) for (let i = 0; i < seg; i++) { onRing(r, i / seg * Math.PI * 2, v); pos.push(...v); }
  for (let j = 0; j + 1 < rings.length; j++) {
    for (let i = 0; i < seg; i++) { const a = j * seg + i, b = j * seg + (i + 1) % seg, c = a + seg, d = b + seg; ix.push(a, c, b, b, c, d); }
  }
  if (capped) {
    for (const [j, turn] of [[0, 1], [rings.length - 1, 0]]) {
      const at = pos.length / 3; pos.push(0, rings[j][0], -0.05);
      for (let i = 0; i < seg; i++) { const a = j * seg + i, b = j * seg + (i + 1) % seg; if (turn) ix.push(at, a, b); else ix.push(at, b, a); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return paint(g, color, kind);
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
/** A bar between two points. */
function bar(a, b, r, color, kind, sides = 5) {
  _a.fromArray(a); _b.fromArray(b);
  const l = _a.distanceTo(_b);
  const g = new THREE.CylinderGeometry(r, r, l, sides, 1);
  _q.setFromUnitVectors(_up, _b.clone().sub(_a).normalize());
  g.applyMatrix4(_m.compose(_a.clone().add(_b).multiplyScalar(0.5), _q, _one));
  return paint(g, color, kind);
}
function box(x0, x1, y0, y1, z0, z1, color, kind) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return paint(g, color, kind);
}

export function buildSkate() {
  const parts = [];
  const boot = loft(RINGS, 20, LEATHER, 0, false);
  // The last two rings are the inside of the collar: wool, not leather.
  {
    const p = boot.attributes.position, c = boot.attributes.color, per = 20 * 6;
    const k = boot.attributes.aKind;
    for (let i = (RINGS.length - 5) * per; i < p.count; i++) { c.setXYZ(i, ...LINING); k.setX(i, 2); }
  }
  parts.push(boot);
  parts.push(loft([[0.058, 0.232, 0.108, 0.068], [0.060, 0.246, 0.116, 0.078], [0.078, 0.246, 0.116, 0.078], [0.080, 0.230, 0.106, 0.066]], 18, DARK, 0, true));
  parts.push(box(-0.058, 0.058, 0.040, 0.060, 0.022, 0.108, DARK, 0));
  // The laces: up both sides of the tongue and crossed in front of it.
  const front = (h, x) => {
    let i = 1; while (i < 8 && RINGS[i + 1][0] < h) i++;
    const A = RINGS[i], B = RINGS[i + 1], t = (h - A[0]) / (B[0] - A[0]);
    const f = A[1] + (B[1] - A[1]) * t, w = A[3] + (B[3] - A[3]) * t;
    return [x, h + 0.003, -f * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / w, 2.2)), 0.42) - 0.005];
  };
  const H = [0.150, 0.168, 0.190, 0.214, 0.240, 0.266];
  for (let i = 0; i + 1 < H.length; i++) {
    const s = 0.027 + 0.003 * i;
    parts.push(bar(front(H[i], -s), front(H[i + 1], s), 0.0052, LACE, 2), bar(front(H[i], s), front(H[i + 1], -s), 0.0052, LACE, 2));
  }
  const knot = front(0.270, 0); knot[2] -= 0.008;
  for (const s of [-1, 1]) {
    const L = [knot, [s * 0.036, 0.284, knot[2] - 0.020], [s * 0.066, 0.268, knot[2] - 0.016], [s * 0.052, 0.246, knot[2] - 0.014], knot];
    for (let i = 0; i + 1 < L.length; i++) parts.push(bar(L[i], L[i + 1], 0.0055, LACE, 2));
    parts.push(bar(knot, [s * 0.024, 0.212, knot[2] - 0.014], 0.0048, LACE, 2));
  }
  for (const g of parts) g.translate(0, STEEL_UP, 0);
  // The steel: a plate, two posts, and the runner with its curl.
  parts.push(box(-0.036, 0.036, 0.124, 0.134, -0.190, 0.106, STEEL, 1));
  for (const z of [-0.125, 0.062]) parts.push(box(-0.016, 0.016, 0.040, 0.130, z - 0.030, z + 0.030, STEEL, 1));
  parts.push(box(-0.0115, 0.0115, 0, 0.052, -0.235, 0.160, STEEL, 1));
  let was = [0, 0.014, -0.230];
  for (let i = 1; i <= 7; i++) {
    const a = i / 7 * 3.9, r = 0.036 - 0.0022 * i;
    const at = [0, 0.014 + 0.036 - r * Math.cos(a) - 0.0022 * i, -0.230 - r * Math.sin(a)];
    const d = Math.hypot(at[1] - was[1], at[2] - was[2]);
    const g = new THREE.BoxGeometry(0.018, 0.026 - 0.0016 * i, d + 0.008);
    g.rotateX(Math.atan2(at[1] - was[1], -(at[2] - was[2])));
    g.translate(0, (at[1] + was[1]) / 2, (at[2] + was[2]) / 2);
    parts.push(paint(g, STEEL, 1));
    was = at;
  }
  const g = mergeGeometries(parts, false);
  g.computeBoundingSphere();
  return g;
}

/** The two of them hanging by their laces, tied together, either side of what they hang on. */
export function buildHanging(one) {
  const parts = [];
  for (const s of [-1, 1]) {
    const g = one.clone();
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.42, s * -0.5 + 0.2, s * 0.10)));
    g.translate(s * 0.125, -0.50 - (s > 0 ? 0.05 : 0), 0.05);
    parts.push(g);
    const top = [s * 0.10, -0.15 - (s > 0 ? 0.05 : 0), -0.055];
    parts.push(bar([0, 0.02, 0.035], top, 0.0055, LACE, 2), bar([s * 0.012, 0.015, 0.04], [top[0] + s * 0.02, top[1], top[2] + 0.02], 0.0055, LACE, 2));
  }
  for (let i = 0; i < 3; i++) {
    const g = paint(new THREE.TorusGeometry(0.040, 0.006, 5, 12).rotateX(Math.PI / 2).translate(0, 0.012 + i * 0.011, 0), LACE, 2);
    parts.push(g);
  }
  const g = mergeGeometries(parts, false);
  g.computeBoundingSphere();
  return g;
}

/** Kicked off and left: one on its side, one leaning on it. */
export function buildLeft(one) {
  const a = one.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.06, 0.5, 1.45))).translate(0.13, 0.085, 0.02);
  const b = one.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.10, -0.35, -0.62))).translate(-0.20, 0.02, -0.06);
  const g = mergeGeometries([a, b], false);
  g.computeBoundingSphere();
  return g;
}

/** Leather, steel and cord in one material: what a spot is made of comes with the shape. */
export function createSkateMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.6, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKind;\nvarying float vKind;\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind; vAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vKind;\nvarying vec3 vAt;\nfloat gR = 0.6, gM = 0.0, gH = 0.0;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
      {
        // tNoise comes with the lights (engine/matter.js). Grain, creases, and wear.
        vec4 a = texture2D( tNoise, vAt.zy * 2.1 + vAt.x * 0.7 ), b = texture2D( tNoise, vAt.xy * 5.3 + vAt.z * 3.1 );
        if ( vKind < 0.5 ) {
          float worn = smoothstep( 0.52, 0.88, a.a * 0.6 + b.b * 0.5 );
          diffuseColor.rgb *= 0.80 + 0.36 * b.a;
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.20, 0.105 ), worn * 0.45 );
          gR = mix( 0.42, 0.74, worn );
          gH = ( b.r + b.g ) * 0.0022 + a.a * 0.0016;
        } else if ( vKind < 1.5 ) {
          // Steel that has been ground: fine lines along it, a little dull.
          // Not all mirror: a strip this thin, in the shade of a boot, would be black.
          gM = 0.45; gR = 0.20 + 0.22 * texture2D( tNoise, vec2( vAt.y * 21.0, vAt.z * 1.1 ) ).a;
          diffuseColor.rgb *= 0.80 + 0.25 * a.b;
        } else { gR = 0.9; diffuseColor.rgb *= 0.74 + 0.36 * smoothstep( 0.2, 0.8, abs( fract( ( vAt.x + vAt.y + vAt.z ) * 48.0 ) * 2.0 - 1.0 ) ); gH = b.b * 0.004; }
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gM;')
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
      {
        vec3 sp = - vViewPosition;
        vec3 sx = dFdx( sp ), sy = dFdy( sp );
        vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx );
        float det = dot( sx, r1 );
        vec3 nn = abs( det ) * normal - sign( det ) * ( dFdx( gH ) * r1 + dFdy( gH ) * r2 );
        if ( dot( nn, nn ) > 1e-20 ) normal = normalize( mix( normal, normalize( nn ), 0.7 ) );
      }`);
    // The lights' chunk, and tNoise with it, has to be known before it is read.
    const at = shader.fragmentShader.indexOf('#include <lights_pars_begin>');
    if (at < 0 || at > shader.fragmentShader.indexOf('void main')) shader.fragmentShader = shader.fragmentShader.replace('varying float vKind;', 'uniform sampler2D tNoise;\nvarying float vKind;');
  };
  m.customProgramCacheKey = () => 'emeem-skate';
  return m;
}
