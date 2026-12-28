import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * EMEEM - the workshop the power-ups, quest items and hazards are built in.
 *
 * Four things live here, all of them there to keep the draw-call count down:
 *
 *   SURFACES   one PBR material whose roughness and metalness come from the
 *              MESH, per vertex, instead of from textures. A leather boot with
 *              a rubber sole and a brass wing is three materials in the real
 *              world and one draw call here. A tiny shared noise texture adds
 *              the grime and the micro-bumps, projected in object space so
 *              nothing needs UVs.
 *   BATCHES    every item is an InstancedMesh, so six lanterns cost what one
 *              does and an empty batch costs nothing.
 *   BILLBOARDS all the soft stuff - glows, steam, dust, pools of light on the
 *              ground, the shadow of a falling rock - is ONE instanced quad
 *              draw per module, additive and ordinary blending together.
 *   ENV        polished metal is a picture of its surroundings. If nobody has
 *              given the scene an environment map these surfaces bring a small
 *              one of their own, and drop it the moment the scene has a real one.
 *
 * Nothing here allocates per frame.
 */

const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ random */

/** Same generator world.js seeds its chunks with. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Two integers in, one well-mixed 32-bit integer out. */
export function hash2(x, y, salt = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const _lat = (x, y, z) => hash2(x + y * 157, z + y * 311, 7) / 4294967295;
/** Value noise in 3D, 0..1. Build time only. */
export function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let fx = x - xi, fy = y - yi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  return L(
    L(L(_lat(xi, yi, zi), _lat(xi + 1, yi, zi), fx), L(_lat(xi, yi + 1, zi), _lat(xi + 1, yi + 1, zi), fx), fy),
    L(L(_lat(xi, yi, zi + 1), _lat(xi + 1, yi, zi + 1), fx), L(_lat(xi, yi + 1, zi + 1), _lat(xi + 1, yi + 1, zi + 1), fx), fy),
    fz,
  );
}

/* ---------------------------------------------------------------- geometry */

const _c = new THREE.Color();
const _out = { r: 0, g: 0, b: 0, rough: 0, metal: 0 };

/**
 * Bakes a surface into a geometry: vertex colour plus the `surf` pair
 * (roughness, metalness). `fn(x, y, z, nx, ny, nz, out)` may vary any of the
 * five per vertex - worn edges, rust, moss.
 */
export function paint(geo, hex, rough, metal, fn) {
  const pos = geo.attributes.position;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  const n = pos.count;
  const col = new Float32Array(n * 3);
  const surf = new Float32Array(n * 2);
  _c.setHex(hex);
  const { r, g, b } = _c;
  for (let i = 0; i < n; i++) {
    _out.r = r; _out.g = g; _out.b = b; _out.rough = rough; _out.metal = metal;
    if (fn) fn(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i), _out);
    col[i * 3] = _out.r; col[i * 3 + 1] = _out.g; col[i * 3 + 2] = _out.b;
    surf[i * 2] = _out.rough; surf[i * 2 + 1] = _out.metal;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('surf', new THREE.BufferAttribute(surf, 2));
  return geo;
}

/** Merges painted parts into one indexed buffer and frees the parts. */
export function fuse(parts) {
  const list = parts.map((g) => {
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'color' && k !== 'surf') g.deleteAttribute(k);
    }
    g.morphAttributes = {};
    if (g.index) return g;
    const m = mergeVertices(g, 1e-4);
    g.dispose();
    return m;
  });
  const out = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/**
 * Skins a stack of rings. Every ring is an array of [x, y, z] with the same
 * count, wound the same way; `capA`/`capB` close the ends with a fan.
 */
export function loft(rings, capA = true, capB = true) {
  const n = rings[0].length;
  const pos = [];
  const idx = [];
  for (const ring of rings) for (const p of ring) pos.push(p[0], p[1], p[2]);
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + ((i + 1) % n);
      const c = a + n, d = b + n;
      idx.push(a, b, c, b, d, c);
    }
  }
  const cap = (ring, flip) => {
    // Its own copy of the rim, so the edge stays an edge instead of smoothing.
    const base = pos.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (const p of ring) { cx += p[0]; cy += p[1]; cz += p[2]; pos.push(p[0], p[1], p[2]); }
    pos.push(cx / n, cy / n, cz / n);
    for (let i = 0; i < n; i++) {
      const a = base + i, b = base + ((i + 1) % n);
      if (flip) idx.push(base + n, b, a); else idx.push(base + n, a, b);
    }
  };
  if (capA) cap(rings[0], true);
  if (capB) cap(rings[rings.length - 1], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A lathe from [radius, y] pairs, with its normals left smooth. */
export function turned(profile, segs = 20) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), segs);
}

/** Moves, turns and scales a geometry in one line. */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3();
export function put(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  geo.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.setScalar(s)));
  return geo;
}

/* ---------------------------------------------------------------- textures */

let _grain = null;
/**
 * 128px of tiling noise, four octaves apart per channel: R coarse blotches,
 * G fine grain, B scratches, A everything together as a height. Generated, so
 * it costs no download, and shared by every surface in the file.
 */
export function grainTexture() {
  if (_grain) return _grain;
  const N = 128;
  const rnd = mulberry32(4021);
  const octave = (cells) => {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    return (x, y) => {
      const fx = (x / N) * cells, fy = (y / N) * cells;
      const xi = Math.floor(fx), yi = Math.floor(fy);
      let u = fx - xi, v = fy - yi;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const at = (a, b) => g[(((b % cells) + cells) % cells) * cells + (((a % cells) + cells) % cells)];
      return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v)
        + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
    };
  };
  const o4 = octave(4), o8 = octave(8), o16 = octave(16), o32 = octave(32), o64 = octave(64);
  const scratch = new Float32Array(N * N);
  for (let s = 0; s < 46; s++) {
    let x = rnd() * N, y = rnd() * N;
    const a = rnd() * TAU, len = 8 + rnd() * 34, v = 0.35 + rnd() * 0.65;
    for (let k = 0; k < len; k++) {
      scratch[((y | 0) & (N - 1)) * N + ((x | 0) & (N - 1))] = v;
      x += Math.cos(a); y += Math.sin(a);
    }
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const big = o4(x, y) * 0.55 + o8(x, y) * 0.3 + o16(x, y) * 0.15;
      const fine = o32(x, y) * 0.55 + o64(x, y) * 0.45;
      data[i] = big * 255;
      data[i + 1] = fine * 255;
      data[i + 2] = scratch[y * N + x] * 255;
      data[i + 3] = Math.max(0, Math.min(1, big * 0.4 + fine * 0.5 + 0.05 - scratch[y * N + x] * 0.25)) * 255;
    }
  }
  _grain = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  _grain.wrapS = _grain.wrapT = THREE.RepeatWrapping;
  _grain.magFilter = THREE.LinearFilter;
  _grain.minFilter = THREE.LinearMipmapLinearFilter;
  _grain.generateMipmaps = true;
  _grain.anisotropy = 2;
  _grain.needsUpdate = true;
  return _grain;
}

let _puffs = null;
/**
 * Four soft sprites in one 256px sheet:
 *   0 GLOW   a clean gaussian: lights, light pools, soft shadows
 *   1 PUFF   a lumpy cloud, lit from above: steam and dust
 *   2 PUFF   another, so a column of them does not repeat
 *   3 SPARK  a hard bright mote
 * RGB is the shading and A the coverage.
 */
export const GLOW = 0, PUFF = 1, PUFF2 = 2, SPARK = 3;
function puffTexture() {
  if (_puffs) return _puffs;
  const N = 256, H = 128;
  const data = new Uint8Array(N * N * 4);
  const cell = (cx, cy, fn) => {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < H; x++) {
        const u = ((x + 0.5) / H) * 2 - 1, v = ((y + 0.5) / H) * 2 - 1;
        fn(u, v, Math.hypot(u, v));
        const i = ((cy * H + y) * N + cx * H + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(1, _px.l)) * 255;
        data[i + 3] = Math.max(0, Math.min(1, _px.a)) * 255;
      }
    }
  };
  const _px = { l: 0, a: 0 };
  // Slightly inside the cell so mipmaps never bleed one sprite into the next.
  cell(0, 0, (u, v, r) => {
    const t = Math.max(0, 1 - r / 0.94);
    _px.l = 1; _px.a = t * t * (3 - 2 * t);
  });
  const cloud = (seed) => (u, v, r) => {
    let n = 0, amp = 0.5, f = 2.1;
    for (let o = 0; o < 4; o++) { n += vnoise(u * f + seed, v * f + seed * 1.7, seed) * amp; amp *= 0.5; f *= 2.07; }
    const edge = r / 0.9 + (0.5 - n) * 0.9;
    const a = Math.max(0, 1 - edge);
    _px.a = Math.min(1, a * 1.9) * (r < 0.95 ? 1 : 0);
    // Lit from above: the top of each lump catches the light.
    const lit = vnoise(u * 3.1 + seed, (v + 0.16) * 3.1 + seed * 1.7, seed) - vnoise(u * 3.1 + seed, (v - 0.16) * 3.1 + seed * 1.7, seed);
    _px.l = 0.80 + v * 0.13 - lit * 0.24;
  };
  cell(1, 0, cloud(3.3));
  cell(0, 1, cloud(11.9));
  cell(1, 1, (u, v, r) => {
    const core = Math.max(0, 1 - r / 0.22);
    const halo = Math.max(0, 1 - r / 0.9);
    _px.l = 1; _px.a = Math.min(1, core * 1.6 + halo * halo * halo * 0.5);
  });
  _puffs = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  _puffs.magFilter = THREE.LinearFilter;
  _puffs.minFilter = THREE.LinearMipmapLinearFilter;
  _puffs.generateMipmaps = true;
  _puffs.needsUpdate = true;
  return _puffs;
}

/* --------------------------------------------------------------- materials */

/** Every surface that may need the stand-in environment, see syncEnv. */
const _surfaces = [];

/** Registers a material for syncEnv. Loaded models go through here too. */
export function track(material) {
  if (!_surfaces.includes(material)) _surfaces.push(material);
  return material;
}

/**
 * The shared PBR surface. Roughness and metalness come from the `surf`
 * attribute paint() baked, colour from the vertices, and grime and bumps from
 * the grain texture in object space.
 *
 * @param {object} [o]
 * @param {number} [o.scale] grain repeats per metre
 * @param {number} [o.bump]  strength of the micro relief
 * @param {number} [o.grime] how far the blotches darken the albedo
 */
export function createSurface(o = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, ...(o.params || {}) });
  const u = {
    uGrain: { value: grainTexture() },
    uGrainScale: { value: o.scale || 2.2 },
    uBump: { value: o.bump === undefined ? 0.012 : o.bump },
    uGrime: { value: o.grime === undefined ? 0.35 : o.grime },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 surf;\nvarying vec2 vSurf;\nvarying vec3 vObj;\nvarying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;\nvObj = position;\nvObjN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vSurf;
varying vec3 vObj;
varying vec3 vObjN;
uniform sampler2D uGrain;
uniform float uGrainScale;
uniform float uBump;
uniform float uGrime;
vec4 grainAt( vec3 p ) {
  vec3 w = abs( vObjN ); w *= w; w /= ( w.x + w.y + w.z + 1e-5 );
  return texture2D( uGrain, p.zy ) * w.x + texture2D( uGrain, p.xz ) * w.y + texture2D( uGrain, p.xy ) * w.z;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec4 grain = grainAt( vObj * uGrainScale );
diffuseColor.rgb *= 1.0 - uGrime * ( 1.0 - grain.r );
// Scratches show bright on metal and pale on leather.
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.02, grain.b * 0.5 );`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp( vSurf.x + ( grain.r - 0.5 ) * 0.28 + ( grain.g - 0.5 ) * 0.12, 0.05, 1.0 );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurf.y;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // Mikkelsen's surface-gradient bump, from the screen derivatives of the
  // grain height. No tangents and no UVs needed.
  vec3 px = dFdx( -vViewPosition ), py = dFdy( -vViewPosition );
  // Metal and enamel are smooth where leather and bark are not.
  float h = grain.a * uBump * mix( 0.14, 1.0, smoothstep( 0.38, 0.75, vSurf.x ) * ( 1.0 - vSurf.y ) );
  vec3 r1 = cross( py, normal ), r2 = cross( normal, px );
  float det = dot( px, r1 );
  vec3 g = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
  normal = normalize( abs( det ) * normal - g + 1e-7 );
}`);
  };
  mat.customProgramCacheKey = () => 'emeem-surface';
  return track(mat);
}

/**
 * Compiles every shader in a group before anything in it is first drawn. A
 * puddle's program takes a phone a few frames to build, and left alone it would
 * be built at the exact moment you first run up to one.
 *
 * Programs depend on the lights, the fog and whether there is an environment
 * map, so if any of those change afterwards this is worth calling again.
 */
export function warmUp(ctx, group) {
  const r = ctx.renderer;
  if (!r || !r.compileAsync || !ctx.scene || !ctx.camera) return Promise.resolve();
  syncEnv(ctx.scene, r);
  return r.compileAsync(group, ctx.camera, ctx.scene).then(() => {}, () => {});
}

/** Thin glass: almost nothing face on, bright at the rim and the highlights. */
export function createGlass(hex = 0xdfeef2, opacity = 0.2) {
  const mat = new THREE.MeshStandardMaterial({
    color: hex, roughness: 0.06, metalness: 0, transparent: true, opacity, depthWrite: false,
  });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
// Fresnel in the alpha: a curved pane is clear in the middle and a line at the edge.
float rim = pow( 1.0 - abs( dot( normalize( vViewPosition ), normal ) ), 2.4 );
diffuseColor.a = clamp( diffuseColor.a + rim * 0.65 + dot( totalSpecular, vec3( 0.5 ) ), 0.0, 0.95 );
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'emeem-glass';
  return track(mat);
}

/* -------------------------------------------------------------------- env */

let _env = null;
/** A dull bright-topped sky over brown ground, prefiltered once. */
function buildEnv(renderer) {
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(10, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `varying vec3 d;
void main(){
  vec3 n = normalize( d );
  vec3 c = mix( vec3( 0.95, 0.97, 1.0 ), vec3( 0.30, 0.46, 0.78 ), smoothstep( 0.0, 0.8, n.y ) );
  c = mix( vec3( 0.13, 0.11, 0.08 ), c, smoothstep( -0.05, 0.06, n.y ) );
  // A tree line, so there is something with an edge to reflect.
  float t = 0.10 + 0.07 * sin( atan( n.x, n.z ) * 9.0 ) + 0.05 * sin( atan( n.x, n.z ) * 23.0 );
  c = mix( vec3( 0.05, 0.07, 0.04 ), c, smoothstep( t - 0.02, t + 0.02, abs( n.y ) + step( n.y, 0.0 ) ) );
  c += vec3( 9.0, 8.2, 6.6 ) * smoothstep( 0.93, 0.985, dot( n, normalize( vec3( 0.45, 0.72, 0.53 ) ) ) );
  gl_FragColor = vec4( c, 1.0 );
}`,
    }),
  );
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.02, 0.1, 20);
  pmrem.dispose();
  sky.geometry.dispose();
  sky.material.dispose();
  return rt.texture;
}

let _envState = -1;
let _envCount = -1;
/**
 * Points every surface at the scene's environment if it has one and at the
 * stand-in if it does not. Runs its loop only when that answer (or the number
 * of surfaces) changes, so calling it every frame costs two compares.
 */
export function syncEnv(scene, renderer) {
  const has = scene.environment ? 1 : 0;
  if (has === _envState && _surfaces.length === _envCount) return;
  _envState = has;
  _envCount = _surfaces.length;
  if (!has && !_env && renderer) {
    // Never the reason the game does not start.
    try { _env = buildEnv(renderer); } catch { _env = null; }
  }
  const want = has ? null : _env;
  for (const m of _surfaces) {
    if (m.envMap === want) continue;
    m.envMap = want;
    m.envMapIntensity = has ? 1 : 0.9;
    m.needsUpdate = true;
  }
}

/* ----------------------------------------------------------------- batches */

/**
 * One kind of thing, drawn any number of times. `parts` is a list of
 * { geometry, material, cast } - body and glass, say - that share a transform.
 */
export function createBatch(parent, capacity, name) {
  let meshes = [];
  let n = 0;
  const api = {
    /** Swap what is drawn: the procedural stand-in for the loaded model. */
    setParts(parts) {
      for (const m of meshes) { parent.remove(m); m.dispose(); }
      meshes = parts.map((p, i) => {
        const m = new THREE.InstancedMesh(p.geometry, p.material, capacity);
        m.name = `${name}-${i}`;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.castShadow = !!p.cast;
        m.receiveShadow = !!p.receive;
        m.renderOrder = p.order || 0;
        // Instances are scattered; push() drops the ones off screen instead.
        m.frustumCulled = false;
        m.count = 0;
        m.visible = false;
        parent.add(m);
        return m;
      });
    },
    begin() { n = 0; },
    push(matrix) {
      if (n >= capacity) return;
      for (let i = 0; i < meshes.length; i++) meshes[i].setMatrixAt(n, matrix);
      n++;
    },
    end() {
      for (let i = 0; i < meshes.length; i++) {
        const m = meshes[i];
        m.visible = n > 0;
        if (n === 0 && m.count === 0) continue;
        m.count = n;
        m.instanceMatrix.needsUpdate = true;
      }
    },
    get count() { return n; },
    get meshes() { return meshes; },
  };
  return api;
}

/* -------------------------------------------------------------- billboards */

/** For push()'s last argument: an upright sprite that haze does not touch. */
export const BEACON = -1;

/**
 * Soft quads, one draw call for the lot.
 *
 * PREMULTIPLIED ALPHA is what lets glows and smoke share it: the blend is
 * (ONE, ONE_MINUS_SRC_ALPHA) and a sprite says how much of the background it
 * hides. `add` 1 hides nothing and is pure light; 0 is ordinary paint.
 */
export function createBillboards(parent, capacity, name) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const A = new Float32Array(capacity * 4); // x y z size
  const B = new Float32Array(capacity * 4); // r g b a
  const C = new Float32Array(capacity * 4); // rotation, sprite, additive, flat
  const attr = (arr, key) => {
    const a = new THREE.InstancedBufferAttribute(arr, 4);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(key, a);
    return a;
  };
  const aA = attr(A, 'aPos'), aB = attr(B, 'aCol'), aC = attr(C, 'aMisc');
  geo.instanceCount = 0;

  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null } }]),
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    // Light pools lie face up and are only ever seen from above, but a puff is
    // built in view space and must never be culled by winding.
    side: THREE.DoubleSide,
    vertexShader: `
attribute vec4 aPos;
attribute vec4 aCol;
attribute vec4 aMisc;
varying vec2 vUvS;
varying vec4 vCol;
varying float vAdd;
varying float vHaze;
#include <fog_pars_vertex>
void main() {
  float c = cos( aMisc.x ), s = sin( aMisc.x );
  vec2 q = vec2( position.x * c - position.y * s, position.x * s + position.y * c ) * aPos.w;
  vec4 mvPosition;
  float pull = 0.0;
  if ( aMisc.w > 0.5 ) {
    // Lying on the ground.
    mvPosition = viewMatrix * vec4( aPos.x + q.x, aPos.y, aPos.z + q.y, 1.0 );
  } else {
    mvPosition = viewMatrix * vec4( aPos.xyz, 1.0 );
    mvPosition.xy += q;
    // The lower half of an upright glow hangs below the floor, and the depth
    // test would cut it off along a hard straight line. Give those corners the
    // depth of the floor in front of them instead: by similar triangles, a drop
    // of h is a step toward the camera of h * distance / camera height.
    pull = max( 0.0, - q.y ) * - mvPosition.z / max( 0.6, cameraPosition.y - aPos.y );
    pull = min( pull, - mvPosition.z * 0.6 );
  }
  gl_Position = projectionMatrix * mvPosition;
  if ( pull > 0.0 ) {
    vec4 nearer = projectionMatrix * vec4( mvPosition.xy, mvPosition.z + pull, 1.0 );
    gl_Position.z = nearer.z / nearer.w * gl_Position.w;
  }
  vec2 cell = vec2( mod( aMisc.y, 2.0 ), floor( aMisc.y * 0.5 ) );
  vUvS = ( cell + position.xy * 0.485 + 0.5 ) * 0.5;
  vCol = aCol;
  vAdd = aMisc.z;
  vHaze = aMisc.w < -0.5 ? 0.0 : 1.0;
  #include <fog_vertex>
}`,
    fragmentShader: `
uniform sampler2D map;
varying vec2 vUvS;
varying vec4 vCol;
varying float vAdd;
varying float vHaze;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D( map, vUvS );
  float a = t.a * vCol.a;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( vCol.rgb * t.rgb, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #ifdef USE_FOG
    // Light in fog dims but keeps its colour; paint in fog turns into fog.
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
    #else
      float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    #endif
    // A beacon is there to be seen through it.
    fogFactor *= vHaze;
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor * ( 1.0 - vAdd ) );
    a *= mix( 1.0, 0.55, fogFactor * vAdd );
  #endif
  gl_FragColor = vec4( gl_FragColor.rgb * a, a * ( 1.0 - vAdd ) );
}`,
  });
  mat.uniforms.map.value = puffTexture();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;   // after the water (1), so steam and glows sit over it
  mesh.visible = false;
  parent.add(mesh);

  let n = 0;
  // One upload range, reused: addUpdateRange() makes a new object every call.
  const range = { start: 0, count: 0 };
  const upload = (a) => {
    a.updateRanges.length = 0;
    a.updateRanges.push(range);
    a.needsUpdate = true;
  };
  return {
    mesh,
    begin() { n = 0; },
    /** Colours are linear and may exceed 1 for something that is a light.
     *  `flat`: true lies on the ground, false stands up, BEACON ignores haze. */
    push(x, y, z, size, r, g, b, a, sprite, add, rot, flat) {
      if (n >= capacity || a <= 0.004 || size <= 0) return;
      const i = n * 4;
      A[i] = x; A[i + 1] = y; A[i + 2] = z; A[i + 3] = size;
      B[i] = r; B[i + 1] = g; B[i + 2] = b; B[i + 3] = a;
      C[i] = rot || 0; C[i + 1] = sprite; C[i + 2] = add; C[i + 3] = flat === true ? 1 : flat || 0;
      n++;
    },
    end() {
      mesh.visible = n > 0;
      geo.instanceCount = n;
      if (n === 0) return;
      range.count = n * 4;
      upload(aA); upload(aB); upload(aC);
    },
    get count() { return n; },
  };
}

/* ----------------------------------------------------------------- loading */

/** Relative to the page, never rooted: the game is served from a sub-path. */
export const PROPS = `${(import.meta.env && import.meta.env.BASE_URL) || './'}assets/props/`;

/** A texture that arrives later. `onReady` fires once it has pixels. */
export function loadTexture(file, { srgb = false, repeat = true } = {}) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(PROPS + file, (t) => {
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      resolve(t);
    }, undefined, () => resolve(null));
  });
}

/**
 * Loads a .glb and bakes it down to plain float geometry, one entry per
 * material: centred on the origin and scaled so its tallest side is `size`.
 *
 * The files are quantised to integers with the real scale left on the node, so
 * the transform has to be applied into fresh floats - applying it to the
 * integer buffers in place would clamp every coordinate to +/-1.
 */
export async function loadModel(file, size, { ground = false } = {}) {
  const gltf = await new GLTFLoader().loadAsync(PROPS + file);
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.geometry;
    const g = new THREE.BufferGeometry();
    const n = src.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(src.attributes.position, i).applyMatrix4(o.matrixWorld);
      box.expandByPoint(v);
      v.toArray(pos, i * 3);
      v.fromBufferAttribute(src.attributes.normal, i).applyMatrix3(nm).normalize();
      v.toArray(nor, i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (src.attributes.uv) g.setAttribute('uv', src.attributes.uv.clone());
    g.setIndex(src.index.clone());
    // PLAIN PBR ONLY. The lantern scan marks its body as transmissive, which the
    // loader turns into a MeshPhysicalMaterial with transmission - and one of
    // those in view makes three.js draw every opaque thing in the scene a
    // second time to refract it. Measured: 115 extra draw calls for a lantern.
    let mat = o.material;
    if (mat.isMeshPhysicalMaterial) {
      const std = new THREE.MeshStandardMaterial().copy(mat);
      mat.dispose();
      mat = std;
    }
    parts.push({ geometry: g, material: track(mat), name: mat.name });
  });
  if (!parts.length) throw new Error(`${file}: no mesh`);
  const c = box.getCenter(new THREE.Vector3());
  const d = box.getSize(new THREE.Vector3());
  const k = size / Math.max(d.x, d.y, d.z);
  for (const p of parts) {
    p.geometry.translate(-c.x, ground ? -box.min.y : -c.y, -c.z);
    p.geometry.scale(k, k, k);
    p.geometry.computeBoundingSphere();
  }
  return parts;
}
