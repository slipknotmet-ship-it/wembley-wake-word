import * as THREE from 'three';
import { load, loadImage, retry } from '../engine/assets.js';
import MADE from './people.json';

/** What a thing is made of. The bake (tools/people/wardrobe.py) writes these numbers on every point. */
export const LAYER = { SKIN: 0, QUILT: 1, WEAVE: 2, CABLE: 3, RIB: 4, TWILL: 5, HAIR: 6, KNIT: 7, LEATHER: 8, CANVAS: 9, EYE: 10, MOUTH: 11 };

/**
 * entities/friendsBody.js  -  fetches the three walkers and unpacks them.
 *
 * The bodies, the clothes they hang in and the sheets they are painted from are
 * made by tools/bake-people.py. What arrives is one list of points for each
 * person and several lists of triangles into it, one for each distance; where the
 * joints are comes with the game itself (people.json), so that the rig can walk
 * even somebody whose body never turned up.
 *
 * Nothing here ever rejects. A dropped connection costs the player a passer-by,
 * not the game: whoever is missing any part of himself is simply not seen.
 */
const AT = 'people/';
export const BONES = MADE.bones;
/** Measurements off the body itself: joints in metres, feet on the ground. */
export const madeOf = (kind) => MADE[kind];

const bodies = { grownup: null, redhead: null, kid: null };
export const bodyOf = (kind) => bodies[kind];

/**
 * How much of them to fetch. One number, 0 to 1: a third of the way up the sheets
 * double, two thirds up the relief does too, and 1 is a computer, which gets a
 * body with three times the triangles as well.
 */
export const detailFor = (level) => [0, 0.3, 0.7, 1][level] ?? 0.3;

/** The points, out of the small numbers they travel in. `n` points, of which the first `face` can change expression. `stuff`: what each part of them is made of. */
function unpack(buf, n, face, ext, stuff) {
  const P = new Int16Array(buf, 0, n * 3);
  let o = n * 6 + ((n * 6) % 4);
  const take = (A, size) => { const a = new A(buf, o, n * size); o += a.byteLength; return a; };
  const position = new Float32Array(n * 3);
  for (let i = 0; i < position.length; i++) position[i] = (P[i] / 32767) * ext;
  const out = { n, position, uv: take(Uint16Array, 2), fab: take(Int16Array, 2), normal: new Int8Array(n * 4), skinIndex: null, skinWeight: new Uint8Array(n * 4), surf: new Uint8Array(n * 4), aux: new Uint8Array(n * 4) };
  // These travel as threes; a graphics card likes fours.
  const N = take(Int8Array, 3); out.skinIndex = take(Uint8Array, 4); const W = take(Uint8Array, 3), A = take(Uint8Array, 3);
  for (let i = 0, a = 0, b = 0; i < n; i++, a += 3, b += 4) {
    const made = stuff[A[a + 2]], hair = made[0] === LAYER.HAIR;
    for (let k = 0; k < 3; k++) { out.normal[b + k] = N[a + k]; out.skinWeight[b + k] = W[a + k]; }
    out.skinWeight[b + 3] = 255 - W[a] - W[a + 1] - W[a + 2];
    for (let k = 0; k < 4; k++) out.surf[b + k] = made[k];
    out.aux[b] = A[a]; out.aux[b + 1] = hair ? A[a + 1] : 0; out.aux[b + 2] = hair ? 0 : A[a + 1]; out.aux[b + 3] = A[a + 2];
  }
  o += (4 - (o % 4)) % 4;
  out.morph = new Int8Array(n * 16);
  out.morph.set(new Int8Array(buf, o, face * 16));
  out.end = o + face * 16;
  return out;
}

/**
 * Which way every strand runs, which is all that hair is lit by. Hair never
 * smiles, so the room its points have for expressions is where it goes. (Lashes do
 * move, with the lid they grow on: they count as hair AND as flesh.)
 */
function comb(a, lists) {
  const P = a.position, T = new Float32Array(a.n * 3);
  for (const l of lists) for (let t = 0; t < l.length; t += 3) {
    const i = l[t], j = l[t + 1], k = l[t + 2];
    if (a.surf[i * 4] !== LAYER.HAIR || a.surf[i * 4 + 3]) continue;
    const u1 = a.uv[j * 2] - a.uv[i * 2], u2 = a.uv[k * 2] - a.uv[i * 2], d = u1 * (a.uv[k * 2 + 1] - a.uv[i * 2 + 1]) - u2 * (a.uv[j * 2 + 1] - a.uv[i * 2 + 1]);
    for (let c = 0; c < 3; c++) {
      const v = ((P[k * 3 + c] - P[i * 3 + c]) * u1 - (P[j * 3 + c] - P[i * 3 + c]) * u2) * Math.sign(d);
      T[i * 3 + c] += v; T[j * 3 + c] += v; T[k * 3 + c] += v;
    }
  }
  for (let i = 0; i < a.n; i++) {
    const m = Math.hypot(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]);
    if (m > 0) for (let c = 0; c < 3; c++) a.morph[i * 16 + c] = Math.round((T[i * 3 + c] / m) * 127);
  }
}
const joined = (a, b) => { const out = new a.constructor(a.length + b.length); out.set(a); out.set(b, a.length); return out; };

function geometryOf(a, lists) {
  const g = new THREE.BufferGeometry(), put = (name, arr, size, normalized) => g.setAttribute(name, new THREE.BufferAttribute(arr, size, normalized));
  put('position', a.position, 3, false); put('normal', a.normal, 4, true); put('uv', a.uv, 2, true); put('aFab', a.fab, 2, true);
  put('skinIndex', a.skinIndex, 4, false); put('skinWeight', a.skinWeight, 4, true); put('aSurf', a.surf, 4, true); put('aAux', a.aux, 4, true);
  const faces = new THREE.InterleavedBuffer(a.morph, 16);
  for (let k = 0; k < 4; k++) g.setAttribute('aFace' + k, new THREE.InterleavedBufferAttribute(faces, 4, k * 4, true));
  let total = 0;
  for (const l of lists) total += l.length;
  const index = new Uint16Array(total), levels = [];
  let o = 0;
  for (const l of lists) { index.set(l, o); levels.push({ start: o, count: l.length }); o += l.length; }
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return { geometry: g, levels };
}

async function one(kind, detail, renderer) {
  const M = MADE[kind], file = (name) => retry(() => load(AT + kind + name, 'arrayBuffer'));
  const sheet = async (name, big, srgb) => {
    const t = new THREE.Texture(await retry(() => loadImage(`assets/${AT}${kind}.${name}${big ? '' : '.small'}.webp`)));
    t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = detail > 0.6 ? 8 : 4; t.needsUpdate = true;
    if (renderer) renderer.initTexture(t);                         // behind the loading card, not on first sight
    return t;
  };
  const [near, colour, slope, fine] = await Promise.all([file('.bin'), sheet('colour', detail > 0.35, true), sheet('slope', detail > 0.8, false), detail > 0.8 ? file('.fine.bin').catch(() => null) : null]);
  let a = unpack(near, M.points, M.face, M.ext, M.stuff), at = a.end;
  const lists = [];
  for (const c of M.triangles.slice(1)) { lists.push(new Uint16Array(near, at, c * 3)); at += c * 6 + ((c * 6) % 4); }
  if (fine) {
    const b = unpack(fine, M.finePoints, M.fineFace, M.ext, M.stuff);
    lists.unshift(new Uint16Array(fine, b.end, M.triangles[0] * 3));
    for (const k of Object.keys(a)) if (a[k].length) a[k] = joined(a[k], b[k]);
    a.n += b.n;
  } else lists.unshift(lists[0]);                                  // the nearest there is
  comb(a, lists);
  return { ...geometryOf(a, lists), colour, slope, detail };
}

/** @returns {Promise<void>} when everybody who is coming has come. */
export async function loadPeople({ detail = 0.3, renderer = null } = {}) {
  await Promise.all(Object.keys(bodies).map((kind) => one(kind, detail, renderer).then((b) => { bodies[kind] = b; }, (e) => {
    console.warn('[people] one of them stayed at home:', kind, e && e.message);
  })));
}
