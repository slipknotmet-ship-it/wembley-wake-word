import * as THREE from 'three';
import { CONFIG } from '../core/config.js';
import { giveMatter } from '../engine/matter.js';
import { FIELD, driftAt, lieAt } from './ground.js';
import { coveAt, coveField } from './coast.js';
import { layMix } from './way.js';
import { lakeIndex, lakeCentreX, lakeCentreZ, shoreWarp, LAKE_HALF_X, LAKE_HALF_Z, carKeep, inFallsVoid, fallsLipZ } from './biome.js';
import { createTracks } from './tracks.js';
import { plantShapes, createPlantMaterial, PLACE_PARS, TRAIL } from './grass.js';
import { BURY_PARS, SNOW_ON } from './snow.js';

/**
 * world/litter.js - what lies on the ground and grows out of it.
 *
 * Nobody believes a floor with nothing on it. This strews it: needles' worth of
 * twigs and cones in a wood, moss cushions with mushrooms beside them, loose
 * stone at the edge of the scree, shells where the lake stops, leaves blown
 * against a wall. None of it stops anybody and none of it is ever in the rules.
 *
 * IT FOLLOWS THE GROUND. The same slow noise that says where the shader lays
 * moss over needles (driftAt in ground.js) says here where the ferns stand, and
 * things gather where things gather: in clumps, along edges, round the feet of
 * whatever is standing there.
 *
 * HOW. The plane is cut into four-metre patches. A patch rolls its own dice once,
 * from its own address, and keeps a list of what lies in it with the furthest
 * distance each thing is worth drawing from, longest first. Every metre or so the
 * patches in front of the lens are walked and what is near enough is copied into
 * one instanced batch per shape. So everything stays where it was, nothing is
 * drawn behind you, and a thing shrinks into the ground before it is dropped.
 */

const PATCH = 4;
const TAU = Math.PI * 2;
const WHITE = [1, 1, 1];
const GY = CONFIG.world.groundY;

/** The sun never moves (see GROUNDS in ground.js), so neither does the way shadows fall, per metre of height. */
const SHADE = (() => { const v = new THREE.Vector3(-0.56, 0.68, 0.47); return [-v.x / v.y, -v.z / v.y]; })();

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------- the hard shapes */

/** Where things are in ground/litter_d.webp, v running down as in a scan. */
const CELL = {
  debris: [0.5, 0, 1, 0.25], bark: [0.25, 0.5, 0.5, 0.75], moss: [0.5, 0.5, 0.75, 0.75], cone: [0.75, 0.5, 0.875, 0.75],
  cap: [0.875, 0.5, 1, 0.625], gills: [0.875, 0.625, 1, 0.75], shell: [0, 0.75, 0.25, 1], paper: [0.25, 0.75, 0.375, 0.875],
  card: [0.375, 0.75, 0.5, 0.875], tin: [0.25, 0.875, 0.375, 1], enamel: [0.375, 0.875, 0.5, 1],
  pebble0: [0.5, 0.75, 0.75, 1], pebble1: [0.75, 0.75, 1, 1],
};

/** A grid of points folded into a shape: f(u, v) gives x, y, z and, if it likes, its own u, v. */
function sheet(cell, nu, nv, f, into) {
  const g = into || { P: [], U: [], I: [] };
  const c = CELL[cell];
  const b = g.P.length / 3;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const p = f(i / nu, j / nv);
      g.P.push(p[0], p[1], p[2]);
      const u = 0.03 + 0.94 * (p[3] ?? i / nu); const v = 0.03 + 0.94 * (p[4] ?? j / nv);
      g.U.push(c[0] + (c[2] - c[0]) * u, c[1] + (c[3] - c[1]) * v);
    }
  }
  const w = nu + 1;
  const near = (a, q) => Math.abs(g.P[a * 3] - g.P[q * 3]) + Math.abs(g.P[a * 3 + 1] - g.P[q * 3 + 1]) + Math.abs(g.P[a * 3 + 2] - g.P[q * 3 + 2]) < 1e-5;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = b + j * w + i;
      // At a pole one side of the square has no length. Leave that half out.
      if (!near(a, a + 1)) g.I.push(a, a + w, a + 1);
      if (!near(a + w, a + w + 1)) g.I.push(a + 1, a + w, a + w + 1);
    }
  }
  return g;
}
function finish(g) {
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(g.P, 3));
  o.setAttribute('uv', new THREE.Float32BufferAttribute(g.U, 2));
  o.setIndex(g.I);
  o.computeVertexNormals();
  // Where a shape closes on itself the two lots of points must agree, or there is a crease.
  const n = o.attributes.normal; const p = o.attributes.position;
  const at = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    if (!at.has(k)) at.set(k, []);
    at.get(k).push(i);
  }
  for (const l of at.values()) {
    if (l.length < 2) continue;
    let x = 0; let y = 0; let z = 0;
    for (const i of l) { x += n.getX(i); y += n.getY(i); z += n.getZ(i); }
    const s = Math.hypot(x, y, z) || 1;
    for (const i of l) n.setXYZ(i, x / s, y / s, z / s);
  }
  return o;
}

/** A round thing with lumps. The underside is left off: it is in the earth. */
const lump = (cell, seed, nu, nv, low, flat) => {
  const r = dice(seed); const q = [r(), r(), r(), r()];
  return finish(sheet(cell, nu, nv, (u, v) => {
    const a = -u * TAU; const e = (Math.PI / 2) * (1 - v * (1 + low));
    const k = 1 + 0.13 * Math.sin(a * 2 + q[0] * 9) * Math.cos(e) + 0.07 * Math.sin(a * 3 + q[1] * 9 + e * 2);
    const x = Math.cos(a) * Math.cos(e) * k; const z = Math.sin(a) * Math.cos(e) * k * (0.72 + q[2] * 0.2);
    return [x, Math.sin(e) * flat * (1 + 0.08 * Math.sin(a + q[3] * 9)), z, 0.5 + x * 0.42, 0.5 + z * 0.42];
  }));
};

/** A bent stick of n sides along a path: at(t) gives x, y, z, radius. */
function stick(g, cell, n, segs, at, turns = 1) {
  return sheet(cell, n, segs, (u, v) => {
    const p = at(v); const q = at(Math.min(1, v + 0.05)); const o = at(Math.max(0, v - 0.05));
    let dx = q[0] - o[0]; let dy = q[1] - o[1]; let dz = q[2] - o[2]; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    // Any two directions square to the path will do for a stick.
    let sx = -dz; let sz = dx; const m = Math.hypot(sx, sz) || 1; sx /= m; sz /= m; if (m < 1e-3) { sx = 1; sz = 0; }
    const ux = -sz * dy; const uy = sz * dx - sx * dz; const uz = sx * dy;
    const a = u * TAU; const c = Math.cos(a) * p[3]; const s = Math.sin(a) * p[3];
    return [p[0] + sx * c + ux * s, p[1] + uy * s, p[2] + sz * c + uz * s, (u * turns) % 1.0001, v];
  }, g);
}

/** Everything made here rather than scanned, near and far. */
function hardShapes() {
  const twig = (seed, far) => {
    const r = dice(seed); const b = 0.10 + r() * 0.16; const c = (r() - 0.5) * 0.5;
    const main = (t) => [t * 2 - 1, 0.03 + b * Math.sin(t * 3.0) * 0.5, c * Math.sin(t * 2.6), 0.034 * (1 - t * 0.62)];
    const g = stick(null, 'bark', far ? 3 : 4, far ? 2 : 4, main);
    if (far) return finish(g);
    for (let i = 0; i < 3; i++) {
      const t0 = 0.28 + i * 0.22 + r() * 0.06; const s = i % 2 ? 1 : -1; const L = 0.55 - i * 0.12; const o = main(t0);
      stick(g, 'bark', 3, 2, (t) => [o[0] + t * L * 0.75, o[1] + t * 0.10 * L, o[2] + s * t * L * (0.9 - t * 0.25), 0.019 * (1 - t * 0.7)]);
    }
    return finish(g);
  };
  const cone = (n, m) => finish(sheet('cone', n, m, (u, v) => {
    // Lying on its side, blunt at the stalk and pointed at the other end.
    const a = -u * TAU; const r = 0.40 * Math.sin(Math.PI * Math.min(1, 0.10 + v * 0.90)) ** 0.62 * (1 - v * 0.30);
    return [v * 2 - 1, 0.36 + Math.sin(a) * r, Math.cos(a) * r, u, v];
  }));
  const mushroom = (n) => {
    const g = sheet('cap', n, 3, (u, v) => { const a = -u * TAU; const e = (v * Math.PI) / 2; return [Math.cos(a) * Math.sin(e), 1.05 + 0.48 * Math.cos(e) - (v > 0.99 ? 0.06 : 0), Math.sin(a) * Math.sin(e), u, v]; });
    sheet('gills', n, 1, (u, v) => { const a = -u * TAU; const r = 1 - v * 0.80; return [Math.cos(a) * r, 0.99 + v * 0.16, Math.sin(a) * r, u, v * 0.6]; }, g);
    stick(g, 'gills', 5, 2, (t) => [0.05 * t, 1.16 - t * 1.25, 0.03 * t, 0.20 + 0.10 * t * t]);
    return finish(g);
  };
  const scallop = finish(sheet('shell', 7, 3, (u, v) => {
    const a = (u - 0.5) * 2.5; const r = 0.10 + v * 0.95 * (1 - 0.10 * Math.abs(u - 0.5) * 2) * (v > 0.99 ? 1 + 0.03 * Math.cos(u * 44) : 1);
    return [Math.sin(a) * r, 0.03 + 0.42 * Math.sin(Math.min(1, v * 1.06) * Math.PI * 0.94) * (1 - Math.abs(u - 0.5) * 0.9), 0.5 - Math.cos(a) * r, u, v];
  }));
  const plate = finish(sheet('debris', 3, 2, (u, v) => { const x = (u - 0.5) * 2; const z = (v - 0.5) * (0.62 - 0.18 * Math.sin(u * 5)); return [x, 0.10 + 0.16 * (1 - x * x) - z * z * 0.7 + 0.05 * Math.sin(u * 9), z + 0.08 * Math.sin(u * 7), u * 0.36, v * 0.32]; }));
  const q = dice(77); const wob = Array.from({ length: 25 }, () => q());
  const paper = finish(sheet('paper', 4, 4, (u, v) => { const i = Math.round(u * 4) + Math.round(v * 4) * 5; return [(u - 0.5) * 1.5 + (wob[i] - 0.5) * 0.18, 0.04 + 0.42 * wob[i] * wob[(i + 7) % 25] + 0.34 * Math.max(0, u + v - 1.5), (v - 0.5) * 2 + (wob[(i + 3) % 25] - 0.5) * 0.18]; }));
  const box = (() => {                     // a carton somebody has stood on
    const g = sheet('card', 2, 2, (u, v) => [(u - 0.5) * 2, 0.10 + 0.16 * Math.abs(u - 0.5) + 0.05 * v, (v - 0.5) * 1.5]);
    sheet('card', 2, 1, (u, v) => [(u - 0.5) * 2, 0.10 + 0.16 * Math.abs(u - 0.5) + 0.05 - v * 0.03, 0.75 + v * 0.55], g);
    sheet('card', 1, 1, (u, v) => [-1 - v * 0.45, 0.18 + v * 0.14, (u - 0.5) * 1.3], g);
    return finish(g);
  })();
  const can = (() => {                     // and a tin, trodden flat in the middle
    const r = (v) => 0.42 * (1 - 0.5 * Math.sin(v * Math.PI) ** 2);
    const g = sheet('tin', 8, 4, (u, v) => { const a = -u * TAU; return [(v - 0.5) * 2, 0.40 + Math.sin(a) * r(v) * 0.9, Math.cos(a) * (0.42 + 0.14 * Math.sin(v * Math.PI))]; });
    for (const e of [0, 1]) sheet('tin', 8, 1, (u, v) => { const a = (e ? u : -u) * TAU; const k = 0.42 * (1 - v); return [(e - 0.5) * (2 - v * 0.12), 0.40 + Math.sin(a) * k * 0.9, Math.cos(a) * k]; }, g);
    return finish(g);
  })();
  const cup = (() => {
    const g = sheet('enamel', 8, 2, (u, v) => { const a = -u * TAU; const k = 0.38 + 0.16 * (1 - v); return [(0.5 - v) * 1.7, 0.50 + Math.sin(a) * k * 0.94, Math.cos(a) * k]; });
    sheet('card', 8, 1, (u, v) => { const a = u * TAU; const k = (0.54 - v * 0.10); return [0.85 - v * 1.5, 0.50 + Math.sin(a) * k * 0.94, Math.cos(a) * k, u, 0.1]; }, g);
    return finish(g);
  })();
  return {
    pebble_a: [lump('pebble0', 3, 7, 4, 0.18, 0.58), lump('pebble0', 3, 5, 2, 0, 0.58)],
    pebble_b: [lump('pebble1', 8, 7, 4, 0.18, 0.46), lump('pebble1', 8, 5, 2, 0, 0.46)],
    cushion: [lump('moss', 21, 9, 4, 0.10, 0.62), lump('moss', 21, 6, 2, 0, 0.62)],
    twig_a: [twig(5), twig(5, true)],
    twig_b: [twig(19), twig(19, true)],
    cone: [cone(8, 6), cone(5, 3)],
    mushroom: [mushroom(9), mushroom(5)],
    scallop: [scallop, null],
    plate: [plate, null],
    root: [finish(stick(null, 'bark', 5, 5, (t) => [t * 2, 0.20 * (1 - t) ** 1.5 - 0.03 + 0.06 * Math.sin(t * 7), 0.22 * Math.sin(t * 4.2), 0.17 * (1 - t) ** 0.8 + 0.015], 2)), null],
    paper: [paper, null],
    box: [box, null],
    can: [can, null],
    cup: [cup, null],
  };
}

/** The scans in ground/litter.bin: small stones, a big shell, two bleached branches. */
function scanned(json, bin) {
  const out = {};
  for (const [name, m] of Object.entries(json)) {
    out[name] = m.lods.map((l) => {
      const p = new Int16Array(bin, l.p, l.v * 4); const pos = new Float32Array(l.v * 3); const k = l.ext / 32767;
      for (let i = 0; i < l.v; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = p[i * 4 + c] * k;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin, l.n, l.v * 4), 4, true));
      g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bin, l.u, l.v * 2), 2, true));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, l.x, l.i), 1));
      return g;
    });
  }
  return out;
}

/* --------------------------------------------------------- the materials */

function createHardMaterial(assets, uniforms) {
  const m = new THREE.MeshLambertMaterial({ map: assets.tex.litterD, normalMap: assets.tex.litterN, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, FIELD, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vTone;\nvarying vec2 vLie;\n${PLACE_PARS}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = turned( normalize( normal / vec3( 1.0, abs( iC.w ), 1.0 ) ) );')
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = turned( position * vec3( 1.0, abs( iC.w ), 1.0 ) ) * iA.w * here();
        vLie = vec2( transformed.y / max( iA.w, 0.001 ), objectNormal.y );
        transformed += iA.xyz;
        vTone = iC.rgb;`);
    shader.fragmentShader = giveMatter(shader.fragmentShader)
      .replace('#include <common>', '#include <common>\nvarying vec3 vTone;\nvarying vec2 vLie;\nuniform float uWet;\nuniform float uSnow;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        // Dark where it goes into the earth, and dirty up to there.
        diffuseColor.rgb *= vTone * mix( 0.36, 1.0, smoothstep( -0.06, 0.34, vLie.x ) );
        diffuseColor.rgb *= mix( 1.0, 0.52, uWet );
        diffuseColor.rgb = mix( diffuseColor.rgb, ${SNOW_ON}, smoothstep( 0.0, 0.5, uSnow ) * smoothstep( 1.0 - 0.75 * uSnow, 1.3 - 0.75 * uSnow, vLie.y ) );`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        gRough = mix( gRough, gRough * 0.25 + 0.12, uWet );
        gRough = mix( gRough, 0.6, uSnow * step( 0.5, vLie.y ) );`);
  };
  m.customProgramCacheKey = () => 'emeem-litter';
  return m;
}

/**
 * What a small thing does to the light next to it. The shadow map has a texel the
 * size of a cone, so these are drawn: one soft patch, dark right under the thing
 * and drawn out the way the sun would draw it. Without it everything floats.
 */
function createShadeMaterial(uniforms) {
  const m = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FIELD, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */`#include <common>
      attribute vec4 iA;      // x y z, how wide
      attribute vec4 iB;      // how high it is, how far off it can be seen, its turn, its breadth for its length
      uniform vec3 uEye;
      varying vec3 vC;
      varying float vDark;
      ${BURY_PARS}
      const vec2 CAST = vec2( ${SHADE[0].toFixed(4)}, ${SHADE[1].toFixed(4)} );`)
      .replace('#include <begin_vertex>', /* glsl */`
        float c = cos( iB.z ), n = sin( iB.z );
        // What has gone under the snow takes its shade along; a tip that looks out keeps a tip's.
        float left = buried( iA.xz, iA.w / ( iB.w > 0.99 ? 0.55 : 0.85 ) );
        vec2 run = CAST * iB.x * left;
        float wide = iA.w * 1.30 * left, grow = length( run ) * 0.35;
        vec2 q = position.xz;
        vec2 o = vec2( q.x * ( wide + grow ), q.y * ( wide * iB.w + grow ) );
        vec3 transformed = vec3( iA.x + o.x * c - o.y * n, iA.y, iA.z + o.x * n + o.y * c );
        transformed.xz += run * 0.42;
        // A pebble the size of a nut hardly darkens the sand under it.
        vDark = ( 0.35 + 0.65 * smoothstep( 0.03, 0.16, iA.w ) ) * ( iB.w > 0.99 ? 0.62 : 1.0 ) * shadeLeft( iA.xz ) * smoothstep( 0.02, 0.30, left );
        vC = vec3( q, 1.0 - smoothstep( iB.y * 0.72, iB.y * 0.95, distance( uEye, iA.xyz ) ) );`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC;\nvarying float vDark;\nuniform float uSunny;')
      .replace('#include <opaque_fragment>', /* glsl */`#include <opaque_fragment>
        float cr = 1.0 - smoothstep( 0.25, 1.0, length( vC.xy ) );
        gl_FragColor.a = cr * 0.55 * uSunny * vC.z * vDark;`)
      .replace('#include <fog_fragment>', '');
  };
  m.customProgramCacheKey = () => 'emeem-litter-shade';
  return m;
}

/* ------------------------------------------------------------- the field */

/** Numbers kept for each thing: see add(). */
const N = 16;

/**
 * @param {{falls:number, solids:Function, sampleGroundY:Function, waterAt:Function}} world
 */
export function createLitter(ctx, assets, world) {
  const group = new THREE.Group();
  group.name = 'litter';
  group.userData.noMirror = true;            // it lies flat or is too small to be missed

  const uniforms = {
    uEye: { value: new THREE.Vector3() },
    uFeet: { value: new THREE.Vector4(0, 0, 1e6, 1e6) },   // player x,z then the Protector x,z
    uTrail: { value: Array.from({ length: TRAIL }, () => new THREE.Vector4(1e6, 1e6, 0, 1)) },
    uSunny: { value: 1 },
    uSwap: { value: 8 },
  };
  const plants = createPlantMaterial(assets, uniforms);
  const hard = createHardMaterial(assets, uniforms);
  const shadeMat = createShadeMaterial(uniforms);

  /** Breadth for length of what is long and thin, for the shade under it. */
  const SLIM = { twig_a: 0.10, twig_b: 0.10, root: 0.2, drift_a: 0.16, drift_b: 0.16, cone: 0.5, kelp: 0.5 };

  /** A photograph of a tuft is paler than the blades it stands in for. This is by how much. */
  const PALE = { grass_a: [0.50, 0.68, 0.40], grass_b: [0.42, 0.64, 0.34], grass_c: [0.60, 0.68, 0.46], marram: [0.74, 0.72, 0.78] };

  /* One kind is one shape near and one far; each of those is one batch. */
  const kinds = [];
  const K = {};
  const reg = (shapes, material) => {
    for (const [name, [near, far]] of Object.entries(shapes)) { K[name] = kinds.length; kinds.push({ name, material, near, far, lod: [null, null], pale: PALE[name] || [1, 1, 1], slim: SLIM[name] || (material === plants ? 1 : 0.84) }); }
  };
  reg(plantShapes(), plants);
  reg(hardShapes(), hard);
  if (assets.litter) reg(scanned(assets.litter.json, assets.litter.bin), hard);
  const batch = (geometry, material, name, cap) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geometry.index;
    for (const k of Object.keys(geometry.attributes)) g.setAttribute(k, geometry.attributes[k]);
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 12), 12);
    buf.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iA', new THREE.InterleavedBufferAttribute(buf, 4, 0));
    g.setAttribute('iB', new THREE.InterleavedBufferAttribute(buf, 4, 4));
    g.setAttribute('iC', new THREE.InterleavedBufferAttribute(buf, 4, 8));
    g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.userData.noMirror = true;
    group.add(mesh);
    return { mesh, g, buf, a: buf.array, cap, n: 0, tris: geometry.index.count / 3 };
  };
  for (const k of kinds) {
    const grassy = /^grass|^marram/.test(k.name);
    k.lod[0] = batch(k.near, k.material, `${k.name} near`, grassy ? 1100 : 700);
    k.lod[1] = k.far ? batch(k.far, k.material, `${k.name} far`, grassy ? 3600 : 1400) : null;
  }
  // The soft patches, all in one.
  const SHADES = 4000;
  const shade = (() => {
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    g.index = q.index;
    g.setAttribute('position', q.attributes.position);
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(SHADES * 8), 8);
    buf.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iA', new THREE.InterleavedBufferAttribute(buf, 4, 0));
    g.setAttribute('iB', new THREE.InterleavedBufferAttribute(buf, 4, 4));
    g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, shadeMat);
    mesh.name = 'contact litter';
    mesh.renderOrder = 0.6;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.userData.noMirror = true;
    group.add(mesh);
    return { mesh, g, buf, a: buf.array, n: 0 };
  })();

  /* ------------------------------------------------ laying out one patch */

  const MOST = 1500;
  const draft = new Float32Array(MOST * N);
  const reach = new Uint8Array(MOST);
  let drafted = 0;
  const live = new Map();
  const spare = [];
  const mix = { a: 0, b: 0, w: 0 };
  const boxes = [];

  /**
   * One thing. `far` is how many metres off it is still worth drawing, `h` how
   * high it stands for its shadow (0 for none), `tall` stretches it upward.
   */
  let rank = 0;
  function add(kind, x, y, z, size, turn, far, r, g, b, tall = 1, h = 0, lean = 0, leanDir = 0) {
    if (drafted >= MOST || kind === undefined) return;
    const o = drafted * N;
    const d = draft;
    d[o] = kind; d[o + 1] = far; d[o + 2] = rank;
    d[o + 3] = x; d[o + 4] = y; d[o + 5] = z; d[o + 6] = size;
    d[o + 7] = turn; d[o + 8] = lean; d[o + 9] = leanDir;
    d[o + 10] = r; d[o + 11] = g; d[o + 12] = b; d[o + 13] = tall;
    d[o + 14] = h; d[o + 15] = size;
    reach[drafted++] = far > 26 ? 0 : far > 19 ? 1 : far > 13 ? 2 : far > 9 ? 3 : 4;
  }

  /* The dice of the patch being laid, and a few things everybody needs from them. */
  let rng = Math.random;
  const between = (a, b) => a + (b - a) * rng();
  const one = (list) => list[(rng() * list.length) | 0];
  const GRASS = ['grass_a', 'grass_b', 'grass_c'];
  const STONES = ['stone_a', 'stone_b', 'stone_c', 'stone_d', 'stone_e'];
  const PEBBLES = ['pebble_a', 'pebble_b'];
  const TWIGS = ['twig_a', 'twig_b'];
  const LEAVES = ['leaves_a', 'leaves_b'];
  /** Grass is never one green. `dry` runs from lush to straw. */
  function grass(x, y, z, high, dry, far = 30, kind = one(GRASS)) {
    const k = between(0.66, 1.16);
    const d = Math.min(1, Math.max(0, dry + (rng() - 0.5) * 0.5));
    add(K[kind], x, y - 0.02, z, high * between(0.85, 1.15), rng() * TAU, far, k * (0.74 + d * 0.66), k * (0.86 + d * 0.22), k * (0.52 + d * 0.40), between(0.72, 1.12), high * 0.35);
  }
  function stone(x, y, z, r, tone, warm = 0, far = 0) {
    const k = tone * between(0.95, 1.55);
    add(K[one(STONES)], x, y - r * between(0.15, 0.5), z, r, rng() * TAU, far || Math.min(30, 8 + r * 90), k * (1 + warm), k, k * (1 - warm), between(0.62, 1.0), r * 0.55, between(-0.3, 0.3), rng() * TAU);
  }
  function pebble(x, y, z, r, tone) {
    const k = tone * between(0.55, 1.45); const w = (rng() - 0.45) * 0.22;
    add(K[one(PEBBLES)], x, y - r * 0.12, z, r, rng() * TAU, Math.min(24, 6 + r * 110), k * (1 + w), k, k * (1 - w), between(0.7, 1.15), r * 0.5, between(-0.15, 0.15), rng() * TAU);
  }
  /** `brown` 1 is what fell last month, 0 is what fell this week. */
  function leaves(x, y, z, size, brown = 1) {
    const k = between(0.60, 1.25) * (0.75 + 0.35 * (1 - brown));
    add(K[one(LEAVES)], x, y + 0.004, z, size, rng() * TAU, 15, k * (0.72 + 0.10 * brown), k * (0.52 + 0.34 * (1 - brown) * rng()), k * 0.45, 1, 0);
  }
  function twig(x, y, z, size, tone = 1) {
    const k = tone * between(0.6, 1.05);
    add(K[one(TWIGS)], x, y, z, size, rng() * TAU, 11 + size * 10, k, k * 0.95, k * 0.88, 1, size * 0.05);
  }
  function fern(x, y, z, size) {
    const k = between(0.7, 1.12); const d = rng() < 0.14 ? 0.6 : rng() * 0.18;
    add(K[rng() < 0.5 ? 'fern_a' : 'fern_b'], x, y - 0.02, z, size, rng() * TAU, 30, k * (0.86 + d), k, k * (0.74 - d * 0.3), between(0.8, 1.2), size * 0.35, rng() * 0.14, rng() * TAU);
  }
  function cushion(x, y, z, r, bright = 1) {
    const k = bright * between(1.2, 2.0);
    add(K.cushion, x, y - r * 0.12, z, r, rng() * TAU, 9 + r * 50, k, k, k * 0.9, between(0.45, 0.9), r * 0.5);
    if (r > 0.10) add(K.sprigs, x, y + r * 0.15, z, r * 1.05, rng() * TAU, 9, k * 0.7, k * 0.75, k * 0.6, between(0.35, 0.6));
  }
  function mushrooms(x, y, z) {
    const n = 1 + ((rng() * 5) | 0); const big = between(0.035, 0.075); const pale = rng() < 0.3 ? 1.5 : 1;
    for (let i = 0; i < n; i++) {
      const r = big * between(0.45, 1);
      add(K.mushroom, x + (rng() - 0.5) * 0.34, y, z + (rng() - 0.5) * 0.34, r, rng() * TAU, 13, pale * between(0.85, 1.1), pale * between(0.9, 1.1), pale, between(0.9, 1.5), r * 1.3, rng() * 0.25, rng() * TAU);
    }
  }

  /** What lies at one spot, by the place it is in and by what the ground is doing there. */
  const LAY = [
    /* FOREST: drift > 0 is moss, < 0 bare mud, and between them needles. */
    (x, y, z, d) => {
      const q = rng();
      if (d > 0.30) {
        if (q < 0.50) {
          const n = 3 + ((rng() * 5) | 0);
          for (let i = 0; i < n; i++) grass(x + (rng() - 0.5) * 0.9, y, z + (rng() - 0.5) * 0.9, between(0.16, 0.40), 0.12);
        } else if (q < 0.66) { fern(x, y, z, between(0.45, 0.85)); if (rng() < 0.5) fern(x + between(0.3, 0.6), y, z + between(-0.5, 0.5), between(0.35, 0.6)); }
        else if (q < 0.80) cushion(x, y, z, between(0.10, 0.30));
        else if (q < 0.87) { stone(x, y, z, between(0.10, 0.22), 0.62); cushion(x + 0.05, y + 0.06, z, between(0.08, 0.15)); }
        else if (q < 0.93) mushrooms(x, y, z);
        else if (q < 0.97) add(K.celandine, x, y, z, between(0.22, 0.38), rng() * TAU, 15, 0.9, 1, 0.9, 1, 0.03);
        else twig(x, y, z, between(0.25, 0.6), 0.8);
      } else if (d > 0.01) {
        // The edge of the moss, where it is creeping out over the needles.
        if (q < 0.38) cushion(x, y, z, between(0.06, 0.20));
        else if (q < 0.55) fern(x, y, z, between(0.35, 0.7));
        else if (q < 0.70) grass(x, y, z, between(0.16, 0.34), 0.3);
        else if (q < 0.80) mushrooms(x, y, z);
        else leaves(x, y, z, between(0.3, 0.6));
      } else if (d > -0.3) {
        if (q < 0.40) { leaves(x, y, z, between(0.35, 0.75), rng()); if (rng() < 0.6) leaves(x + between(-0.6, 0.6), y, z + between(-0.6, 0.6), between(0.3, 0.6), rng() * 0.6); }
        else if (q < 0.55) twig(x, y, z, between(0.18, 0.55));
        else if (q < 0.70) { const n = 1 + ((rng() * 3) | 0); for (let i = 0; i < n; i++) { const k = between(1.2, 2.2); add(K.cone, x + (rng() - 0.5) * 0.5, y - 0.005, z + (rng() - 0.5) * 0.5, between(0.045, 0.075), rng() * TAU, 13, k, k * 0.95, k * 0.9, 1, 0.035); } }
        else if (q < 0.82) { const k = between(0.6, 1.1); add(K.plate, x, y - 0.01, z, between(0.07, 0.18), rng() * TAU, 12, k, k * 0.9, k * 0.8, 1, 0.02, between(-0.2, 0.2), rng() * TAU); }
        else if (q < 0.90) pebble(x, y, z, between(0.02, 0.055), 0.6);
        else if (q < 0.95) fern(x, y, z, between(0.35, 0.65));
        else grass(x, y, z, between(0.14, 0.28), 0.5);
      } else if (q < 0.45) leaves(x, y, z, between(0.2, 0.5));
      else if (q < 0.7) twig(x, y, z, between(0.2, 0.5), 0.7);
      else pebble(x, y, z, between(0.02, 0.06), 0.5);
    },
    /* MOUNTAIN: drift > 0 is scree, < 0 turf, and between them gravel. */
    (x, y, z, d) => {
      const q = rng();
      if (d > 0.45) {
        if (q < 0.75) stone(x, y, z, between(0.08, 0.30) * (rng() < 0.15 ? 1.6 : 1), 0.95, 0.01);
        else if (q < 0.86) { stone(x, y, z, between(0.14, 0.26), 0.9); grass(x + 0.15, y, z + 0.1, between(0.12, 0.24), 0.7); }
        else pebble(x, y, z, between(0.04, 0.08), 0.9);
      } else if (d > 0.01) {
        // Rolled down and stopped here.
        const n = 1 + ((rng() * 4) | 0);
        for (let i = 0; i < n; i++) stone(x + (rng() - 0.5) * 0.9, y, z + (rng() - 0.5) * 0.9, between(0.03, 0.15), 0.95, 0.01);
      } else if (d > -0.15) {
        if (q < 0.62) { const n = 1 + ((rng() * 4) | 0); for (let i = 0; i < n; i++) stone(x + (rng() - 0.5) * 0.7, y, z + (rng() - 0.5) * 0.7, between(0.02, 0.07), 0.95); }
        else if (q < 0.78) { const r = between(0.14, 0.28); stone(x, y, z, r, 0.92); for (let i = 0; i < 2; i++) { const a = rng() * TAU; grass(x + Math.cos(a) * r, y, z + Math.sin(a) * r, between(0.12, 0.26), 0.6); } }
        else if (q < 0.92) grass(x, y, z, between(0.10, 0.22), 0.75);
        else cushion(x, y, z, between(0.06, 0.14), 0.9);
      } else if (q < 0.62) {
        const n = 3 + ((rng() * 5) | 0);
        for (let i = 0; i < n; i++) grass(x + (rng() - 0.5) * 0.9, y, z + (rng() - 0.5) * 0.9, between(0.14, 0.34), 0.45);
      } else if (q < 0.78) {
        // Alpine flowers: violet, blue, white, one colour to a cushion.
        const c = one([[0.62, 0.42, 1.0], [0.45, 0.55, 1.05], [1.1, 1.1, 1.1], [1.0, 0.45, 0.72]]);
        const n = 1 + ((rng() * 3) | 0);
        for (let i = 0; i < n; i++) { const k = between(0.8, 1.1); add(K.alpine, x + (rng() - 0.5) * 0.7, y, z + (rng() - 0.5) * 0.7, between(0.20, 0.34), rng() * TAU, 22, c[0] * k, c[1] * k, c[2] * k, between(0.8, 1.2), 0.04); }
      } else if (q < 0.86) cushion(x, y, z, between(0.08, 0.22));
      else if (q < 0.92) add(K.rosette, x, y, z, between(0.14, 0.24), rng() * TAU, 15, 0.9, 1, 0.8, 1, 0.03);
      else stone(x, y, z, between(0.08, 0.22), 0.85);
    },
    /* BEACH: drift > 0 is shingle. */
    (x, y, z, d) => {
      const q = rng();
      if (d > 0.25) {
        const n = 2 + ((rng() * 4) | 0);
        for (let i = 0; i < n; i++) pebble(x + (rng() - 0.5) * 0.9, y, z + (rng() - 0.5) * 0.9, between(0.03, 0.11), 1.7);
        if (q < 0.14) shell(x, y, z);
      } else if (d > 0.01) {
        const n = 2 + ((rng() * 5) | 0);
        for (let i = 0; i < n; i++) pebble(x + (rng() - 0.5) * 1.1, y, z + (rng() - 0.5) * 1.1, between(0.015, 0.07), 1.9);
      } else if (q < 0.26) {
        // Whatever rolled here rolled here together.
        const n = 2 + ((rng() * 6) | 0);
        for (let i = 0; i < n; i++) pebble(x + (rng() + rng() - 1) * 0.7, y, z + (rng() + rng() - 1) * 0.5, between(0.012, 0.05), 2.1);
      } else if (q < 0.44) { shell(x, y, z); if (rng() < 0.5) shell(x + between(-0.4, 0.4), y, z + between(-0.4, 0.4)); }
      else if (q < 0.4425) {
        // One big grey limb, sunk in. Small and pale and many, they were bones.
        const k = between(0.95, 1.25); const big = between(0.7, 1.3);
        add(K[rng() < 0.5 ? 'drift_a' : 'drift_b'], x, y - 0.03 - big * 0.06, z, big, rng() * TAU, 28, k * 0.94, k * 0.97, k, between(0.45, 0.65), 0.06, between(-0.08, 0.08), rng() * TAU);
      } else if (q < 0.49) twig(x, y, z, between(0.25, 0.8), 2.6);
      // No seaweed up here: dry and by itself it is a spider. It lies along the water.
    },
    /* CITY: drift > 0 is the old paving, with green in its joints. */
    (x, y, z, d) => {
      const q = rng();
      if (d > 0.3) {
        if (q < 0.30) grass(x, y, z, between(0.06, 0.16), 0.55, 14);
        else if (q < 0.45) pebble(x, y, z, between(0.015, 0.04), 0.7);
        else if (q < 0.55) leaves(x, y, z, between(0.2, 0.4));
      } else if (q < 0.30) {
        // The wind has swept them together: some of the street is thick with them and most has none.
        const n = Math.round(smooth(0.46, 0.62, lieAt(x * 4.3 + 7, z * 4.3)) * 9 + rng() * 0.6);
        for (let i = 0; i < n; i++) leaves(x + between(-0.5, 0.5), y, z + between(-0.4, 0.4), between(0.25, 0.55), rng()); }
      else if (q < 0.38) pebble(x, y, z, between(0.012, 0.035), 0.9);
      else if (q < 0.41) rubbish(x, y, z);
    },
  ];
  /** Mown grass under old trees: short, a little of it let grow, and what the trees dropped. */
  function lawn(x, y, z) {
    const q = rng();
    if (q < 0.55) { const n = 2 + ((rng() * 3) | 0); for (let i = 0; i < n; i++) grass(x + (rng() - 0.5) * 1.1, y, z + (rng() - 0.5) * 1.1, between(0.10, 0.22), 0.16); }
    else if (q < 0.80) leaves(x, y, z, between(0.28, 0.6), rng());
    else if (q < 0.84) add(K.celandine, x, y, z, between(0.18, 0.30), rng() * TAU, 15, 0.9, 1, 0.9, 1, 0.03);
  }
  function shell(x, y, z) {
    const k = between(0.8, 1.1);
    if (rng() < 0.2) add(K.lambis, x, y - 0.02, z, between(0.08, 0.13), rng() * TAU, 15, k, k * 0.97, k * 0.94, 1, 0.05, between(-0.4, 0.4), rng() * TAU);
    else { const c = one([[1, 1, 1], [1.05, 0.9, 0.8], [0.8, 0.72, 0.78], [1.1, 1.05, 0.95]]); add(K.scallop, x, y - 0.006, z, between(0.035, 0.075), rng() * TAU, 12, c[0] * k, c[1] * k, c[2] * k, between(0.7, 1.1), 0.02, between(-0.3, 0.3), rng() * TAU); }
  }
  function rubbish(x, y, z) {
    const q = rng(); const k = between(0.7, 1.05);
    if (q < 0.40) add(K.paper, x, y, z, between(0.09, 0.16), rng() * TAU, 17, k, k * 0.98, k * 0.93, between(0.4, 1.0), 0.03);
    else if (q < 0.60) add(K.box, x, y, z, between(0.14, 0.24), rng() * TAU, 20, k, k, k, 1, 0.05);
    else if (q < 0.80) { const c = one([[0.9, 0.35, 0.25], [0.35, 0.55, 0.8], [0.9, 0.9, 0.85], [0.45, 0.7, 0.4]]); add(K.can, x, y - 0.005, z, between(0.055, 0.065), rng() * TAU, 13, c[0], c[1], c[2], 1, 0.05); }
    else { const c = one([[1, 1, 1], [0.85, 0.72, 0.55]]); add(K.cup, x, y - 0.01, z, between(0.055, 0.07), rng() * TAU, 13, c[0] * k, c[1] * k, c[2] * k, 1, 0.05); }
  }

  /** What gathers at the foot of a trunk, a boulder or a wall. */
  function skirt(B, c, x0, z0) {
    const w = c.max.x - c.min.x; const l = c.max.z - c.min.z; const high = c.max.y - GY;
    if (c.min.y > GY + 0.4 || high < 0.3) return;
    const seed = dice((Math.round(c.min.x * 64) * 73856093) ^ (Math.round(c.min.z * 64) * 19349663));
    const keep = rng;
    rng = seed;
    const cx = (c.min.x + c.max.x) / 2; const cz = (c.min.z + c.max.z) / 2;
    const wall = high > 5 && Math.max(w, l) > 3;
    const trunk = high > 2.5 && !wall;
    const n = Math.min(90, Math.round((w + l) * 2 * (wall ? 4.2 : B === 3 ? 2.5 : 8)) + (trunk ? 8 : 4));
    for (let i = 0; i < n; i++) {
      // Somewhere along the edge, and mostly hard up against it. Round things are
      // smaller than their boxes, so there it starts a little way in.
      rank = i / n;
      const a = rng() * TAU; const out = rng() ** 2 * (wall ? 0.9 : 0.55) + (wall ? 0.06 : -0.04);
      let x; let z;
      if (wall || B === 3) {
        const s = rng() * (w + l) * 2;
        if (s < w) { x = c.min.x + s; z = c.min.z - out; } else if (s < w + l) { x = c.max.x + out; z = c.min.z + s - w; }
        else if (s < 2 * w + l) { x = c.min.x + s - w - l; z = c.max.z + out; } else { x = c.min.x - out; z = c.min.z + s - 2 * w - l; }
      } else { x = cx + Math.cos(a) * (w / 2 + out); z = cz + Math.sin(a) * (l / 2 + out); }
      const q = rng(); const turn = rng();
      // Only the part that lies in the patch being laid; the next patch lays the rest.
      if (x < x0 || z < z0 || x >= x0 + PATCH || z >= z0 + PATCH || carKeep(x, z, 0.1, false)) { burn(); continue; }
      const y = world.sampleGroundY(x, z);
      if (B === 0) {
        if (trunk && i < 5) { const k = between(0.5, 0.8); add(K.root, cx + Math.cos(a) * w * 0.30, y, cz + Math.sin(a) * l * 0.30, between(0.45, 0.8), -a + 0, 24, k, k * 0.94, k * 0.86, 1, 0.08); }
        else if (q < 0.26) cushion(x, y, z, between(0.08, 0.24)); else if (q < 0.44) fern(x, y, z, between(0.35, 0.75)); else if (q < 0.64) grass(x, y, z, between(0.2, 0.42), 0.15);
        else if (q < 0.72) mushrooms(x, y, z); else leaves(x, y, z, between(0.25, 0.5));
      } else if (B === 1) {
        if (q < 0.55) grass(x, y, z, between(0.14, 0.36), 0.5); else if (q < 0.85) stone(x, y, z, between(0.04, 0.15), 0.95); else cushion(x, y, z, between(0.07, 0.16));
      } else if (B === 2) {
        if (q < 0.40) pebble(x, y, z, between(0.02, 0.07), 1.0); else if (q < 0.62) marram(x, y, z, between(0.3, 0.6)); else if (q < 0.8) shell(x, y, z);
      } else if (q < 0.40) leaves(x, y, z, between(0.22, 0.5), turn); else if (q < 0.58) grass(x, y, z, between(0.08, 0.30), 0.5, 22); else if (q < 0.80) pebble(x, y, z, between(0.015, 0.05), 0.6);
      else if (q < 0.92) rubbish(x, y, z);
    }
    rng = keep;
  }
  /** Keeps the dice in step for the things another patch will lay. */
  function burn() { for (let i = 0; i < 3; i++) rng(); }
  function marram(x, y, z, high) {
    const k = between(0.85, 1.25);
    add(K.marram, x, y - 0.03, z, high, rng() * TAU, 34, k * 1.30, k * 1.10, k * 0.86, between(0.85, 1.25), high * 0.35);
  }

  /** Metres inside the waterline, as in the shader: positive in the lake. */
  function lakeIn(x, z) {
    const c = coveAt(z, ctx.state.env);
    if (c) return coveField(x, z, c);
    const i = lakeIndex(z);
    const ox = x - lakeCentreX(i);
    return Math.min(LAKE_HALF_Z + shoreWarp(ox) - Math.abs(z - lakeCentreZ(i)), LAKE_HALF_X - Math.abs(ox));
  }

  /** Spots tried in one patch, place by place. Times `level.share`, which is more than one on a computer. */
  const TRIES = [92, 72, 52, 48];
  function lay(px, pz) {
    drafted = 0;
    const x0 = px * PATCH; const z0 = pz * PATCH;
    const mine = dice((px * 374761393) ^ (pz * 668265263) ^ 0x5bd1e995);
    rng = mine;
    layMix(x0 + 2, z0 + 2, ctx.state.env, mix);
    const B = mix.w > 0.5 ? mix.b : mix.a;
    const lake = lakeIn(x0 + 2, z0 + 2);
    if (lake < 5) {
      // Along the water: what it throws up lies in a line, and stays in it.
      if (lake > -9) {
        for (let i = 0; i < 16; i++) {
          rank = i / 16;
          const x = x0 + rng() * PATCH; const z = z0 + rng() * PATCH; const f = lakeIn(x, z); const q = rng();
          if (inFallsVoid(x, z, 0.5)) continue;
          if (f > -4.2 && f < -2.0) {
            if (q < 0.34) { const k = between(1.2, 2.2); add(K.kelp, x, GY, z, between(0.35, 0.8), rng() * 0.9 - 0.45, 24, k, k * 0.95, k * 0.8, 1, 0.03); }
            else if (q < 0.60) { for (let n = 0; n < 3; n++) pebble(x + (rng() - 0.5), GY, z + (rng() - 0.5) * 0.5, between(0.02, 0.07), 0.9); } else if (q < 0.78) shell(x, GY, z); else if (q < 0.9) twig(x, GY, z, between(0.2, 0.6), 1.6);
          } else if (f > -2.0 && f < 0.3 && q < 0.45) pebble(x, GY, z, between(0.02, 0.06), 0.6);
          else if (f < -4.2 && lieAt(x * 2, z * 2) > 0.60) { const n = 1 + ((rng() * 3) | 0); for (let j = 0; j < n; j++) marram(x + (rng() - 0.5) * 0.7, GY, z + (rng() - 0.5) * 0.7, between(0.45, 0.9)); }
        }
      }
      if (lake < -1.5) {
        const tries = TRIES[B] * (level.by ? level.by[B] : 1);      // studio: engine/studio/undergrowth.js
        // Asked once for the patch: nearly all of them are nowhere near a street.
        const cars = carKeep(x0 + 2, z0 + 2, 3.2, false);
        // What only a computer has comes after the rest, so the rest lies the same everywhere.
        // And what is too fine for a small phone to draw is not laid on one.
        for (let i = 0; i < tries * level.share; i++) {
          rank = (i + 0.5) / tries;
          const x = x0 + rng() * PATCH; const z = z0 + rng() * PATCH;
          const go = rng();
          layMix(x, z, ctx.state.env, mix);
          const b = rng() < mix.w ? mix.b : mix.a;
          if (mix.front && go > 0.16) continue;           // somebody sweeps the promenade
          // Nothing is strewn evenly: some of it lies thick and some of it not at all.
          if (go > 0.22 + 1.1 * smooth(0.32, 0.62, lieAt(x * 3.1 + 40, z * 3.1))) continue;
          if (inFallsVoid(x, z, 0.5) || (cars && carKeep(x, z, 0.15, false)) || inside(x, z)) continue;
          if (lakeIn(x, z) > -5) continue;
          if (mix.lawn > 0 && b < 2 && rng() < mix.lawn) { lawn(x, GY, z); continue; }
          LAY[b](x, world.sampleGroundY(x, z), z, driftAt(b, x, z));
        }
        // From here on with dice of its own, or the dunes would change with the quality.
        rng = dice((px * 668265263) ^ (pz * 374761393) ^ 0x2545f491);
        if (B === 2 && !inFallsVoid(x0 + 2, z0 + 2, 3)) {
          // Marram holds the tops of the dunes, and every clump of it starts another.
          const many = smooth(0.50 - level.dune * 0.14, 0.70 - level.dune * 0.12, lieAt(x0 * 1.7 + 11, z0 * 1.7)) * (16 + level.dune * 16) + (world.sampleGroundY(x0 + 2, z0 + 2) > GY + 0.25 ? 9 : 0);
          const cx = x0 + rng() * PATCH; const cz = z0 + rng() * PATCH;
          for (let i = 0; i < many; i++) { rank = i / (25 + level.dune * 20); const x = cx + (rng() + rng() - 1) * OVER; const z = cz + (rng() + rng() - 1) * 1.8; if (!inside(x, z) && !(cars && carKeep(x, z, 0.2, false))) marram(x, world.sampleGroundY(x, z), z, between(0.35, 0.95)); }
        }
      }
    }
    for (let i = 0; i < boxes.length; i++) skirt(B, boxes[i], x0, z0);
  }
  /** Is a point inside something that stands there? */
  function inside(x, z) {
    for (let i = 0; i < boxes.length; i++) { const b = boxes[i]; if (b.min.y < GY + 0.4 && x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z) return true; }
    return false;
  }

  const key = (px, pz) => (px + 32768) * 65536 + (pz + 32768);
  function make(px, pz) {
    const x0 = px * PATCH; const z0 = pz * PATCH;
    // The chunk it lies in has to be standing first: what gathers, gathers round that.
    if (!world.solids(x0 - 1.2, z0 - 1.2, x0 + PATCH + 1.2, z0 + PATCH + 1.2, boxes)) return false;
    lay(px, pz);
    const p = spare.pop() || { px: 0, pz: 0, n: 0, a: new Float32Array(0), high: 0 };
    p.px = px; p.pz = pz; p.n = drafted;
    if (p.a.length < drafted * N) p.a = new Float32Array(Math.ceil((drafted * 1.25) / 32) * 32 * N);
    let k = 0;
    for (let r = 0; r < 5; r++) for (let i = 0; i < drafted; i++) if (reach[i] === r) { p.a.set(draft.subarray(i * N, i * N + N), k * N); k++; }
    live.set(key(px, pz), p);
    return true;
  }

  /* ----------------------------------------------- what is drawn just now */

  /** One number for how much there is: 0 the smallest phone, 1 a desktop computer. */
  const level = { share: 1, far: 1, near: 8, reach: 30, shade: true, by: null, dune: 0 };
  function setDetail(tier, detail) {
    const share = [0.22, 0.55, 0.9, 1][tier] * (1 + detail * 0.9);
    if (share > level.share) again = true;    // what is laid already has not got the rest
    level.share = share;
    level.far = [0.55, 0.75, 0.9, 1][tier] + detail * 0.5;
    level.near = [0, 5.5, 7.6, 9][tier] + detail * 6;
    uniforms.uSwap.value = Math.max(0.01, level.near);
    level.shade = tier > 0;
    level.reach = 34 * level.far;
    filled.x = 1e9;
  }
  let again = false;
  const filled = { x: 1e9, y: 1e9, z: 1e9, yaw: 0, tan: 0, holes: false };
  const stats = { triangles: 0, things: 0, patches: 0 };

  /**
   * How far past its limits a thing is still put on the list, in metres. The list is
   * made again before the lens has gone that far, so whatever joins it or leaves it
   * has no size yet, or none any more.
   */
  const SPARE = 1.5;
  /** And how far outside its own patch a thing may stand: a clump of marram is not square. */
  const OVER = 2.1;
  const eyeWas = new THREE.Vector3(1e9, 0, 0);

  function put(l, a, o, far, f, sign) {
    if (l.n >= l.cap) return;
    const t = l.a; const q = l.n * 12;
    t[q] = a[o + 3]; t[q + 1] = a[o + 4]; t[q + 2] = a[o + 5]; t[q + 3] = a[o + 6];
    t[q + 4] = a[o + 7]; t[q + 5] = a[o + 8]; t[q + 6] = a[o + 9]; t[q + 7] = far;
    t[q + 8] = a[o + 10] * f[0]; t[q + 9] = a[o + 11] * f[1]; t[q + 10] = a[o + 12] * f[2]; t[q + 11] = a[o + 13] * sign;
    l.n++;
    stats.things++;
  }

  /** Where something this big gives its fine shape away: a pebble close by, a boulder further off. Twin of here() in grass.js. */
  const swapAt = (size) => level.near * (0.38 + Math.min(size, 0.5) * 1.7);

  function fill(ex, ey, ez, yaw, tan, cutZ, dip) {
    for (const k of kinds) { k.lod[0].n = 0; if (k.lod[1]) k.lod[1].n = 0; }
    shade.n = 0;
    const cs = Math.cos(yaw); const sn = Math.sin(yaw);
    const hz = ctx.hazards && ctx.hazards.near ? ctx.hazards : null;
    const R = level.reach;
    // Looking down, and more so from the top of a dune, the foot of the picture takes in
    // as much ground to either side as a level look does this many metres further on.
    const low = Math.max(0, ey - GY) * dip;
    stats.things = 0;
    for (const p of live.values()) {
      const mx = p.px * PATCH + 2 - ex; const mz = p.pz * PATCH + 2 - ez;
      // Ahead of the lens is -z when yaw is 0. How far along the view, and how far across it?
      const along = -mz * cs - mx * sn; const across = mx * cs - mz * sn;
      if (tan < 50 && (along < -2.9 - OVER || Math.abs(across) > (Math.max(along + 2.9 + OVER, 0) + low) * tan + 2.9 + OVER + SPARE + 1)) continue;
      // From here to the nearest of it, and the spare.
      const pd = Math.hypot(mx, mz) - 2.9 - OVER - SPARE;
      if (pd > R) continue;
      const risky = hz && hz.near(p.px * PATCH + 2, p.pz * PATCH + 2, 3);
      const a = p.a;
      for (let i = 0, o = 0; i < p.n; i++, o += N) {
        const far = a[o + 1] * level.far;
        if (pd > far) { if (a[o + 1] < 26) { /* the rest of the list is nearer still */ if (pd > far * 1.45) break; } continue; }
        if (a[o + 2] > level.share) continue;
        const x = a[o + 3]; const z = a[o + 5];
        if (z < cutZ && z < fallsLipZ(x)) continue;
        const dx = x - ex; const dz = z - ez;
        const d = Math.sqrt(dx * dx + dz * dz + ey * ey);
        if (d > far + SPARE) continue;
        // Most of a patch near by is beside the picture or under the lens.
        if (tan < 50) {
          const to = -dz * cs - dx * sn;
          if (to < -0.8 || Math.abs(dx * cs - dz * sn) > (Math.max(to, 0) + low) * tan + SPARE + a[o + 6]) continue;
        }
        if (risky && hz.near(x, z, 0.1)) continue;
        const k = kinds[a[o]];
        // Big things are worth their fine shape from further off. Round the distance
        // where they swap, both are there for a stride or two: see here() in grass.js.
        const S = swapAt(a[o + 6]);
        const fine = k.lod[1] ? Math.min(S, far) : level.near ? far : 0;
        if (d < fine + SPARE) put(k.lod[0], a, o, fine, WHITE, 1);
        if (k.lod[1] && d > S * 0.72 - SPARE) put(k.lod[1], a, o, far, k.pale, -1);
        if (level.shade && a[o + 14] > 0 && a[o + 6] > 0.028 && shade.n < SHADES && d < 4 + a[o + 6] * 110 && d < 19) {
          const t = shade.a; const q = shade.n * 8;
          t[q] = x; t[q + 1] = Math.max(a[o + 4], GY) + 0.028; t[q + 2] = z; t[q + 3] = a[o + 6] * (k.material === plants ? 0.55 : 0.85);
          t[q + 4] = a[o + 14]; t[q + 5] = Math.min(far, 19, 4.6 + a[o + 6] * 120); t[q + 6] = a[o + 7]; t[q + 7] = k.slim;
          shade.n++;
        }
      }
    }
    stats.triangles = 0;
    for (const k of kinds) {
      for (const l of k.lod) {
        if (!l) continue;
        l.mesh.visible = l.n > 0;
        l.g.instanceCount = l.n;
        if (!l.n) continue;
        stats.triangles += l.n * l.tris;
        l.buf.clearUpdateRanges();
        l.buf.addUpdateRange(0, l.n * 12);
        l.buf.needsUpdate = true;
      }
    }
    shade.mesh.visible = shade.n > 0;
    shade.g.instanceCount = shade.n;
    if (shade.n) { shade.buf.clearUpdateRanges(); shade.buf.addUpdateRange(0, shade.n * 8); shade.buf.needsUpdate = true; stats.triangles += shade.n * 2; }
    stats.patches = live.size;
  }

  /**
   * @param budget how many patches may be laid now. Each is a thousandth of a second.
   * @returns true if every patch in reach is there
   */
  let doneX = 1e9; let doneZ = 1e9;
  function stream(ex, ez, budget) {
    // All there, and not half a metre on: three hundred questions with the same answers.
    if (Math.abs(ex - doneX) + Math.abs(ez - doneZ) < 0.5) return true;
    doneX = 1e9;
    let missing = 0;
    const R = level.reach + 5.6;      // half a patch, what overhangs it, and the half metre above
    const r = Math.ceil(R / PATCH);
    const cx = Math.floor(ex / PATCH); const cz = Math.floor(ez / PATCH);
    for (const [k, p] of live) {
      const dx = p.px * PATCH + 2 - ex; const dz = p.pz * PATCH + 2 - ez;
      if (dx * dx + dz * dz > (R + 9) * (R + 9)) { live.delete(k); spare.push(p); }
    }
    // Nearest first: rings round the one under the lens.
    for (let q = 0; q <= r; q++) {
      for (let i = -q; i <= q; i++) {
        for (let j = -q; j <= q; j += (i === -q || i === q || q === 0) ? 1 : 2 * q) {
          const dx = (cx + i) * PATCH + 2 - ex; const dz = (cz + j) * PATCH + 2 - ez;
          if (dx * dx + dz * dz > R * R || live.has(key(cx + i, cz + j))) continue;
          if (budget <= 0) return false;
          // No world there yet to lay it on: ask again next time.
          if (make(cx + i, cz + j)) budget--; else missing++;
        }
      }
    }
    if (!missing) { doneX = ex; doneZ = ez; }
    return true;
  }

  const tracks = createTracks(world.sampleGroundY, ctx.state.env);
  group.add(tracks.mesh);
  const _f = new THREE.Vector3();
  let trailAt = 0; let lastX = 1e9; let lastZ = 1e9;
  const trail = uniforms.uTrail.value;

  /** Every frame, whatever the phase. Nearly always this is a few subtractions. */
  function update(dt, s, L, cutZ) {
    const cam = ctx.camera;
    if (!cam) return;
    const e = cam.position;
    uniforms.uEye.value.copy(e);
    // A shadow is as dark as the sun is bright beside the rest of the sky.
    uniforms.uSunny.value = L ? 0.42 + 0.58 * Math.min(1, L.sunI / 2.4) * (1 - 0.5 * L.wet) : 1;
    const p = s.player && s.player.pos;
    const m = s.monster && s.monster.pos;
    if (p) {
      uniforms.uFeet.value.set(p.x, p.z, m ? m.x : 1e6, m ? m.z : 1e6);
      for (let i = 0; i < TRAIL; i++) if (trail[i].z > 0) trail[i].z = Math.max(0, trail[i].z - dt / 4.5);
      const dx = p.x - lastX; const dz = p.z - lastZ;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.42) {
        if (d2 < 25 && p.y < GY + 0.25) { trail[trailAt].set(lastX, lastZ, 0.9, 0.62); trailAt = (trailAt + 1) % TRAIL; }
        lastX = p.x; lastZ = p.z;
      }
    }
    if (level.shade) tracks.update(dt, s, L);
    cam.getWorldDirection(_f);
    const yaw = Math.atan2(-_f.x, -_f.z);
    // Looking straight down there is no "behind": then all of it is drawn.
    const tan = _f.y < -0.7 ? 99 : Math.tan((cam.fov * Math.PI) / 360) * Math.max(0.4, cam.aspect) * 1.12 * (1 + Math.max(0, -_f.y) * 0.5);
    if (again) { for (const p of live.values()) spare.push(p); live.clear(); again = false; doneX = 1e9; }
    const whole = stream(e.x, e.z, live.size ? 2 : 1e9);
    let dy = Math.abs(yaw - filled.yaw); if (dy > Math.PI) dy = TAU - dy;
    // Up and down counts as well: a lens that comes down to the hand at the start of a
    // run gets nearer to everything without moving along. And where it will be by the
    // next frame counts, because a car is past the spare metre and a half in three.
    const gone = Math.hypot(e.x - filled.x, e.y - filled.y, e.z - filled.z) + Math.min(SPARE, e.distanceTo(eyeWas));
    eyeWas.copy(e);
    if (gone < SPARE - 0.1 && dy < 0.07 && Math.abs(tan - filled.tan) < 0.1 && whole === !filled.holes && cutZ === filled.cutZ) return;
    if (!whole && gone < 0.5 && dy < 0.07 && cutZ === filled.cutZ && filled.holes) return;
    filled.x = e.x; filled.y = e.y; filled.z = e.z; filled.yaw = yaw; filled.tan = tan; filled.holes = !whole; filled.cutZ = cutZ;
    fill(e.x, e.y, e.z, yaw, tan, cutZ, Math.max(0, -_f.y));
  }

  /** A new run: lay all of it at once, while nobody is looking. */
  function reset(x, z) {
    for (const p of live.values()) spare.push(p);
    live.clear();
    filled.x = doneX = 1e9;
    stream(x, z + 5, 1e9);
    for (const t of trail) t.z = 0;
    lastX = 1e9;
    tracks.reset();
  }

  return { group, update, reset, setDetail, swapAt, uniforms, stats, kinds, level, tracks, materials: [plants, hard, shadeMat, tracks.mesh.material] };
}
