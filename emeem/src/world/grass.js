import * as THREE from 'three';
import { FIELD } from './ground.js';
import { BURY_PARS } from './snow.js';
import { giveLeaf, WIND_PARS } from '../engine/matter.js';

/**
 * world/grass.js - everything small that grows: grass by the blade, ferns,
 * flowers, moss, and the leaves that fell off something.
 *
 * It makes the SHAPES and the one material they all wear. Where each of them
 * stands is decided in litter.js, which also picks the near or the far shape.
 *
 * A near tuft is real blades: each is a strip that bends three times, with a
 * midrib and veins painted on it and light shining through it. A blade a
 * centimetre wide is thinner than a pixel ten metres out, where it would
 * crawl, so there the same tuft is two crossed photographs of one.
 */

/** Where things are in ground/leaf_d.webp: u0, v0 (bottom), u1, v1 (top). */
const CELL = {
  fern0: [0, 0.5, 0.15625, 1], fern1: [0.15625, 0.5, 0.3125, 1], rosette: [0.3125, 0.5625, 0.4375, 1],
  green: [0.4375, 0.5625, 0.484375, 1], straw: [0.484375, 0.5625, 0.53125, 1], spike: [0.53125, 0.5625, 0.59375, 1],
  kelp: [0.59375, 0.5625, 0.65625, 1],
  leaf0: [0, 0.265625, 0.125, 0.4921875], leaf1: [0.125, 0.265625, 0.25, 0.4921875],
  leaf2: [0.25, 0.265625, 0.375, 0.4921875], leaf3: [0.375, 0.265625, 0.5, 0.4921875],
  round0: [0.5, 0.359375, 0.6328125, 0.4921875], round1: [0.6328125, 0.359375, 0.765625, 0.4921875], lobe: [0.765625, 0.375, 0.8828125, 0.4921875],
  star: [0.5, 0.24609375, 0.609375, 0.35546875], sun: [0.609375, 0.23046875, 0.734375, 0.35546875], bell: [0.734375, 0.23046875, 0.859375, 0.35546875],
  moss0: [0.671875, 0.78125, 0.78125, 1], moss1: [0.78125, 0.78125, 0.890625, 1], moss2: [0.890625, 0.78125, 1, 1],
  moss3: [0.671875, 0.5625, 0.78125, 0.78125], moss4: [0.78125, 0.5625, 0.890625, 0.78125], moss5: [0.890625, 0.5625, 1, 0.78125],
  tuft0: [0, 0, 0.25, 0.2421875], tuft1: [0.25, 0, 0.5, 0.2421875], tuft2: [0.5, 0, 0.75, 0.2421875], tuft3: [0.75, 0, 1, 0.2421875],
};

/* ------------------------------------------------------------ the shapes */

/** Collects strips. `give` is how far a vertex swings in the wind: 0 at the root, 1 at the tip. */
function shape() {
  const P = []; const N = []; const U = []; const G = []; const I = [];
  const v = (x, y, z, nx, ny, nz, u, w, give) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    P.push(x, y, z); N.push(nx / l, ny / l, nz / l); U.push(u, w); G.push(give);
    return P.length / 3 - 1;
  };
  return {
    v, tri: (a, b, c) => I.push(a, b, c), quad: (a, b, c, d) => I.push(a, b, c, c, b, d),
    /**
     * A strip along a path. at(t) gives [x, y, z, half width], side is the
     * direction its width runs in, `up` how much of its light it takes as if it
     * faced the sky. The tip is a point when its width is nothing.
     */
    strip(cell, segs, at, side, up, give, v0 = 0, v1 = 1) {
      const c = CELL[cell];
      let a = -1; let b = -1;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const [x, y, z, h] = at(t);
        const q = at(Math.min(1, t + 0.04)); const o = at(Math.max(0, t - 0.04));
        // Across the strip and along it: the face looks the third way.
        const tx = q[0] - o[0]; const ty = q[1] - o[1]; const tz = q[2] - o[2];
        let nx = side[1] * tz - side[2] * ty; let ny = side[2] * tx - side[0] * tz; let nz = side[0] * ty - side[1] * tx;
        const l = Math.hypot(nx, ny, nz) || 1; const s = ny < 0 ? -1 : 1;
        nx = (nx / l) * s * (1 - up); ny = (ny / l) * s * (1 - up) + up; nz = (nz / l) * s * (1 - up);
        const w = c[1] + (c[3] - c[1]) * (v0 + (v1 - v0) * t);
        const g = give * t * t;
        if (h < 1e-4) { const e = v(x, y, z, nx, ny, nz, (c[0] + c[2]) / 2, w, g); I.push(a, b, e); return; }
        // Turned out at the edges, so that a flat strip takes the light like a round one.
        const e = 0.30;
        const m = v(x - side[0] * h, y - side[1] * h, z - side[2] * h, nx - side[0] * e, ny - side[1] * e, nz - side[2] * e, c[0], w, g);
        const n = v(x + side[0] * h, y + side[1] * h, z + side[2] * h, nx + side[0] * e, ny + side[1] * e, nz + side[2] * e, c[2], w, g);
        if (i) I.push(a, b, m, m, b, n);
        a = m; b = n;
      }
    },
    /** One flat picture: centre, two half axes. */
    card(cell, cx, cy, cz, ax, ay, az, bx, by, bz, up, g0, g1) {
      const c = CELL[cell];
      let nx = ay * bz - az * by; let ny = az * bx - ax * bz; let nz = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nz) || 1; const s = ny < 0 ? -1 : 1;
      nx = (nx / l) * s * (1 - up); ny = (ny / l) * s * (1 - up) + up; nz = (nz / l) * s * (1 - up);
      const i = v(cx - ax - bx, cy - ay - by, cz - az - bz, nx, ny, nz, c[0], c[1], g0);
      v(cx + ax - bx, cy + ay - by, cz + az - bz, nx, ny, nz, c[2], c[1], g0);
      v(cx - ax + bx, cy - ay + by, cz - az + bz, nx, ny, nz, c[0], c[3], g1);
      v(cx + ax + bx, cy + ay + by, cz + az + bz, nx, ny, nz, c[2], c[3], g1);
      I.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    },
    done() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setAttribute('give', new THREE.Float32BufferAttribute(G, 1));
      g.setIndex(I);
      return g;
    },
  };
}

const dice = (seed) => () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };
const TAU = Math.PI * 2;

/** A tuft: blades out of one root, the outer ones lying further over. One metre tall at size 1. */
function tuft(seed, blades, segs, { wide = 0.034, splay = 0.55, arch = 0.5, root = 0.10, dry = 0.25, spikes = 0 } = {}) {
  const r = dice(seed);
  const s = shape();
  for (let i = 0; i < blades + spikes; i++) {
    const a = (i / (blades + spikes)) * TAU * 2.618 + r() * 0.8;
    const out = Math.sqrt((i + 0.5) / (blades + spikes));
    const tall = i >= blades ? 0.95 + r() * 0.25 : (0.55 + r() * 0.5) * (1.08 - out * 0.32);
    const reach = splay * (0.25 + out) * (0.6 + r() * 0.8);
    const dx = Math.cos(a); const dz = Math.sin(a);
    const x0 = dx * root * out; const z0 = dz * root * out;
    const droop = arch * (0.35 + r() * 0.9) * out;
    const t0 = r() * TAU;
    const side = [Math.cos(t0) * 0.35 - dz * 0.94, 0, Math.sin(t0) * 0.35 + dx * 0.94];
    const w = i >= blades ? 0.055 : wide * (0.7 + r() * 0.6);
    const at = (t) => [x0 + dx * reach * t * t * 0.9 + dx * reach * 0.12 * t, tall * (t - droop * t * t * t * 0.62), z0 + dz * reach * t * t * 0.9 + dz * reach * 0.12 * t,
      i >= blades ? w : w * (1 - t ** 2.2) * (t < 0.15 ? 0.7 + t * 2 : 1)];
    s.strip(i >= blades ? 'spike' : r() < dry ? 'straw' : 'green', segs, at, side, 0.45, 1, 0.02, 0.98);
  }
  return s.done();
}

/** The same from further off: two photographs of a tuft, crossed. */
function tuftFar(cells, height = 1, width = 1.1, n = 2) {
  const s = shape();
  for (let q = 0; q < n; q++) {
    const a = (q / n) * Math.PI + 0.3;
    const x = Math.cos(a) * width * 0.5; const z = Math.sin(a) * width * 0.5;
    s.card(cells[q % cells.length], 0, height * 0.5, 0, x, 0, z, 0, height * 0.5, 0, 0.8, 0, 1);
  }
  return s.done();
}

/** Fronds that rise out of a crown and bow over. Size 1 reaches one metre out. */
function fern(seed, fronds, segs) {
  const r = dice(seed);
  const s = shape();
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * TAU + (r() - 0.5) * 0.7;
    const L = 0.72 + r() * 0.34;
    const rise = 0.42 + r() * 0.34;
    const dx = Math.cos(a); const dz = Math.sin(a);
    const roll = (r() - 0.5) * 0.5;
    const at = (t) => [dx * L * (t * 0.92 + 0.02), L * (rise * Math.sin(t * 2.15) * 0.98 - t * t * t * 0.12) + 0.01, dz * L * (t * 0.92 + 0.02), 0.155 * L];
    s.strip(r() < 0.5 ? 'fern0' : 'fern1', segs, at, [-dz * Math.cos(roll), Math.sin(roll), dx * Math.cos(roll)], 0.35, 0.55);
  }
  return s.done();
}

/** Leaves flat on the ground round a middle, with a flower or two standing in it. */
function rosette(seed) {
  const r = dice(seed);
  const s = shape();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + (r() - 0.5) * 0.5;
    const L = 0.7 + r() * 0.35;
    const dx = Math.cos(a); const dz = Math.sin(a);
    s.strip('rosette', 3, (t) => [dx * L * (t + 0.02), L * 0.30 * Math.sin(t * 2.6) + 0.02, dz * L * (t + 0.02), 0.15 * L], [-dz, 0, dx], 0.3, 0.15);
  }
  for (let i = 0; i < 2; i++) {
    const x = (r() - 0.5) * 0.3; const z = (r() - 0.5) * 0.3; const h = 0.55 + r() * 0.35;
    s.strip('green', 1, (t) => [x * (1 + t), h * t, z * (1 + t), 0.018], [1, 0, 0], 0.5, 0.5, 0.2, 0.5);
    s.card('sun', x * 2, h, z * 2, 0.16, 0.02, 0, 0, 0.05, 0.16, 0.5, 0.5, 0.5);
  }
  return s.done();
}

/** Round leaves close to the ground with small flowers over them. `flower` names the picture. */
function carpet(seed, flower, leaves, flowers, high) {
  const r = dice(seed);
  const s = shape();
  const L = ['round0', 'round1', 'lobe'];
  for (let i = 0; i < leaves; i++) {
    const a = i * 2.4; const d = Math.sqrt((i + 0.5) / leaves) * 0.9;
    const k = 0.16 + r() * 0.12; const t = r() * TAU; const q = (r() - 0.5) * 0.6;
    s.card(L[i % 3], Math.cos(a) * d, 0.05 + r() * 0.16, Math.sin(a) * d, Math.cos(t) * k, q * k, Math.sin(t) * k, -Math.sin(t) * k, (r() - 0.3) * 0.5 * k, Math.cos(t) * k, 0.25, 0.1, 0.1);
  }
  for (let i = 0; i < flowers; i++) {
    const a = r() * TAU; const d = Math.sqrt(r()) * 0.85; const x = Math.cos(a) * d; const z = Math.sin(a) * d;
    const h = high * (0.7 + r() * 0.6); const k = 0.11 + r() * 0.05; const t = r() * TAU;
    s.strip('green', 1, (q) => [x, h * q, z, 0.014 * (1 - q * 0.5)], [1, 0, 0], 0.5, 0.6, 0.2, 0.5);
    s.card(flower, x, h, z, Math.cos(t) * k, 0.03, Math.sin(t) * k, -Math.sin(t) * k * 0.9, k * 0.45, Math.cos(t) * k * 0.9, 0.35, 0.6, 0.6);
  }
  return s.done();
}

/** What fell: curled leaves lying anyhow. Each is folded along its rib. */
function fallen(seed, n, cells) {
  const r = dice(seed);
  const s = shape();
  for (let i = 0; i < n; i++) {
    const a = r() * TAU; const d = r() ** 0.7; const x = Math.cos(a) * d; const z = Math.sin(a) * d;
    const L = 0.20 + r() * 0.13; const t = r() * TAU; const dx = Math.cos(t); const dz = Math.sin(t);
    const curl = (r() - 0.3) * 0.5; const roll = (r() - 0.5) * 0.9; const lift = 0.012 + r() * 0.03;
    s.strip(cells[i % cells.length], 2, (q) => [x + dx * L * (q - 0.5), lift + L * Math.max(0, curl * (q - 0.5) * (q - 0.5) * 2.4 + Math.abs(roll) * 0.10), z + dz * L * (q - 0.5), L * 0.27],
      [-dz * Math.cos(roll), Math.sin(roll), dx * Math.cos(roll)], 0.1, 0.02);
  }
  return s.done();
}

/** Moss by the sprig, packed into a cushion's edge. */
function sprigs(seed, n) {
  const r = dice(seed);
  const s = shape();
  for (let i = 0; i < n; i++) {
    const a = i * 2.4; const d = Math.sqrt((i + 0.5) / n); const t = r() * TAU; const k = 0.26 + r() * 0.14;
    const lx = Math.cos(a) * d * 0.5; const lz = Math.sin(a) * d * 0.5;
    s.card(`moss${i % 6}`, Math.cos(a) * d * 0.8, k * 0.82, Math.sin(a) * d * 0.8, Math.cos(t) * k * 0.62, 0, Math.sin(t) * k * 0.62, lx * 0.4, k, lz * 0.4, 0.75, 0, 0.1);
  }
  return s.done();
}

/** Weed the water left behind: ribbons lying over each other in waves. */
function kelp(seed) {
  const r = dice(seed);
  const s = shape();
  for (let i = 0; i < 5; i++) {
    const t = -0.5 + r(); const dx = Math.cos(t); const dz = Math.sin(t); const L = 1.1 + r() * 0.8;
    const x = (r() - 0.5) * 0.5; const z = (r() - 0.5) * 0.9; const p = r() * TAU; const w = 0.07 + r() * 0.05;
    s.strip('kelp', 6, (q) => [x + dx * L * (q - 0.5) - dz * 0.12 * Math.sin(q * 7 + p), 0.025 + 0.05 * Math.max(0, Math.sin(q * 9 + p)), z + dz * L * (q - 0.5) + dx * 0.12 * Math.sin(q * 7 + p), w], [-dz, 0.15, dx], 0.1, 0);
  }
  return s.done();
}

/** Every plant, near and far. A far shape of null means it is simply gone by then. */
export function plantShapes() {
  const T = ['tuft0', 'tuft1', 'tuft2', 'tuft3'];
  return {
    grass_a: [tuft(11, 15, 3), tuftFar([T[0], T[3]])],
    grass_b: [tuft(37, 11, 3, { splay: 0.8, arch: 0.8, dry: 0.15 }), tuftFar([T[1], T[2]])],
    grass_c: [tuft(71, 12, 3, { wide: 0.028, splay: 0.45, arch: 0.35, dry: 0.5, spikes: 3 }), tuftFar([T[3], T[1]])],
    marram: [tuft(91, 20, 3, { wide: 0.022, splay: 0.62, arch: 0.75, root: 0.16, dry: 0.72, spikes: 2 }), tuftFar([T[3], T[0]], 1, 1.25)],
    fern_a: [fern(5, 8, 5), fern(5, 5, 3)],
    fern_b: [fern(29, 6, 5), fern(29, 5, 3)],
    rosette: [rosette(13), null],
    celandine: [carpet(17, 'star', 9, 4, 0.5), null],
    alpine: [carpet(23, 'bell', 5, 9, 0.75), carpet(23, 'bell', 0, 6, 0.75)],
    leaves_a: [fallen(41, 8, ['leaf0', 'leaf1', 'leaf0']), fallen(41, 5, ['leaf0', 'leaf1', 'leaf0'])],
    leaves_b: [fallen(43, 6, ['leaf1', 'leaf3', 'leaf0']), null],
    sprigs: [sprigs(47, 8), null],
    kelp: [kelp(53), kelp(53)],
  };
}

/* ---------------------------------------------------------- the material */

/**
 * Turns an instance's twelve numbers into a place to stand. Both of litter's
 * materials use it: `iA` x y z size, `iB` turn, lean, lean's direction and how
 * far off it can still be seen, `iC` tint and stretch.
 */
export const PLACE_PARS = /* glsl */`
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iC;
uniform vec3 uEye;
uniform float uSwap;      // how far off a thing with no size swaps its fine shape for its rough one
${BURY_PARS}
vec3 turned( vec3 p ) {
	float c = cos( iB.x ), s = sin( iB.x );
	p = vec3( p.x * c - p.z * s, p.y, p.x * s + p.z * c );
	float cl = cos( iB.z ), sl = sin( iB.z ), cd = cos( iB.y ), sd = sin( iB.y );
	float al = p.x * cl + p.z * sl, up = p.y;
	p.y = up * cd - al * sd;
	al = al * cd + up * sd - ( p.x * cl + p.z * sl );
	p.x += cl * al; p.z += sl * al;
	return p;
}
// Nothing pops: it grows out of the ground as you come near, and sinks back. Where
// a thing has a rough shape for further off, that one (its stretch is written as a
// minus) grows up inside the fine one first, and then the fine one sinks inside it.
float here() {
	float d = distance( uEye, iA.xyz );
	float swap = uSwap * ( 0.38 + 1.7 * min( iA.w, 0.5 ) );   // swapAt() in litter.js
	float k = ( 1.0 - smoothstep( iB.w * 0.86, iB.w, d ) ) * buried( iA.xz, iA.w );      // and goes under in the snow
	return iC.w < 0.0 ? k * smoothstep( swap * 0.72, swap * 0.86, d ) : k;
}
`;

/** How many of the hand's last places are remembered by the grass it ran over. */
export const TRAIL = 9;

export function createPlantMaterial(assets, uniforms) {
  const m = new THREE.MeshLambertMaterial({ map: assets.tex.leafD, alphaTest: 0.38, side: THREE.DoubleSide, alphaToCoverage: true });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, FIELD, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute float give;
        uniform float uTime;
        uniform vec4 uFeet;
        uniform vec4 uTrail[ ${TRAIL} ];
        varying vec3 vTone;
        varying float vUp;
        varying float vThin;
        ${PLACE_PARS}
        ${WIND_PARS}`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        vec3 objectNormal = turned( normalize( normal / vec3( 1.0, abs( iC.w ), 1.0 ) ) );`)
      .replace('#include <begin_vertex>', /* glsl */`
        float size = iA.w * here();
        vec3 transformed = turned( position * vec3( 1.0, abs( iC.w ), 1.0 ) ) * size;
        vec2 at = iA.xz;
        float tall = max( transformed.y, 0.0 );
        float sway = give * abs( iC.w ) * size;
        float gust = sin( uTime * 1.7 + at.x * 0.35 + at.y * 0.22 ) * 0.5 + sin( uTime * 3.9 + at.x * 1.1 + position.x * 3.0 ) * 0.22;
        // Now and then a gust comes over the field. You see it as a wave of light:
        // blades it has laid over show the sky their whole length.
        float sweep = gustAt( at );
        transformed.xz += WIND * ( 0.10 + 0.13 * gust * ( 1.0 + sweep * 1.4 ) + 0.40 * sweep ) * sway;
        transformed.y -= 0.16 * sweep * sway;
        // Grass gives way to whatever runs through it, and is slow to get up again.
        vec2 w = at + transformed.xz;
        vec2 d1 = w - uFeet.xy; float k1 = 1.0 - smoothstep( 0.20, 1.05, length( d1 ) );
        vec2 d2 = w - uFeet.zw; float k2 = 1.0 - smoothstep( 0.5, 2.0, length( d2 ) );
        vec2 push = normalize( d1 + 0.001 ) * k1 + normalize( d2 + 0.001 ) * k2;
        float flat_ = max( k1, k2 );
        for ( int i = 0; i < ${TRAIL}; i ++ ) {
          vec2 d = w - uTrail[ i ].xy;
          float k = uTrail[ i ].z * ( 1.0 - smoothstep( uTrail[ i ].w * 0.35, uTrail[ i ].w, length( d ) ) );
          push += normalize( d + 0.001 ) * k * 0.7;
          flat_ = max( flat_, k );
        }
        transformed.xz += push * tall * 0.9;
        transformed.y -= tall * 0.74 * min( flat_, 1.0 );
        transformed += iA.xyz;
        vUp = position.y;
        vThin = give;
        vTone = iC.rgb * ( 1.0 + 0.45 * sweep * give );`);
    shader.fragmentShader = giveLeaf(shader.fragmentShader)
      .replace('#include <common>', '#include <common>\nuniform float uSnow;\nuniform float uWet;\nvarying vec3 vTone;\nvarying float vUp;\nvarying float vThin;')
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        // Thin blades vanish in the smaller mips; win back what averaging lost.
        vec2 tx = vMapUv * 1024.0;
        vec2 dx = dFdx( tx ), dy = dFdy( tx );
        diffuseColor.a *= 1.0 + 0.32 * max( 0.0, 0.5 * log2( max( dot( dx, dx ), dot( dy, dy ) ) ) );
        // Down among the stalks it is dark.
        diffuseColor.rgb *= vTone * mix( 0.34, 1.18, smoothstep( -0.05, 0.55, vUp ) ) * mix( 1.0, 0.72, uWet );
        // Straw lets less through than a green blade does.
        gThin = smoothstep( 0.02, 0.6, vThin ) * 0.9 * clamp( 1.5 - max( vTone.r - vTone.g, 0.0 ) * 4.0 - vTone.r * 0.35, 0.25, 1.0 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.58, 0.61, 0.65 ), smoothstep( 0.12, 0.85, uSnow ) * ( 0.25 + 0.6 * smoothstep( 0.05, 0.5, vUp ) ) );`)
      // Lit by the shape's own soft normals, the same from both sides.
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
  };
  m.customProgramCacheKey = () => 'emeem-plants';
  return m;
}
