import * as THREE from 'three';
import { MATTER } from '../engine/matter.js';
import { FIELD } from './ground.js';

/**
 * world/buildingBatch.js - every house in sight, drawn in one go.
 *
 * All the pieces houses are made of lie in one set of buffers (Yard in buildingKit.js).
 * What is drawn is a list of stretches of it, each with a place to put it, and the
 * graphics chip takes the whole list at once (WEBGL_multi_draw). That is why no two
 * houses need to be alike: another house is another list, not another draw.
 *
 * There are three lists, because three pictures are taken of the city: the one you see,
 * the one the sun sees, and the one in the puddles.
 *
 * The bottom row of a matrix that only moves and turns is always 0 0 0 1, so those four
 * numbers carry what the shader has to know of the house (see pack(), and DRAW in
 * buildingSkin.js, which reads them and puts the row back).
 *
 * three.js knows this way of drawing as BatchedMesh. This is a leaner one of our own: it
 * only has to look like one to the renderer, which asks for the fields that start with
 * an underscore. Where the chip cannot take lists, three.js goes through them one by one.
 */

const SLOTS = 3072;
const DRAWS = 6144;

class Draws {
  constructor() {
    this.starts = new Int32Array(DRAWS); this.counts = new Int32Array(DRAWS); this.ids = new Uint32Array(128 * (DRAWS / 128));
    this.n = 0; this.corners = 0;
    this.texture = new THREE.DataTexture(this.ids, 128, DRAWS / 128, THREE.RedIntegerFormat, THREE.UnsignedIntType);
    this.texture.needsUpdate = true;
  }
  add(first, count, slot) {
    const i = this.n;
    // Two stretches that follow on from each other are one.
    if (i && this.ids[i - 1] === slot && this.starts[i - 1] + this.counts[i - 1] * 4 === first * 4) { this.counts[i - 1] += count; this.corners += count; return; }
    if (i >= DRAWS) return;
    this.starts[i] = first * 4; this.counts[i] = count; this.ids[i] = slot; this.n++; this.corners += count;
  }
}

/** What a house tells the shader, in numbers a float holds exactly. */
export function pack(row, cut, cutAt, storey) {
  return row + 512 * (cut + 16 * (cutAt + 4 * Math.round((storey - 2) * 20)));
}

export class HouseBatch extends THREE.Mesh {
  /** @param {{value:number}} since  how old the list is, for FADE in buildingSkin.js */
  constructor(yard, material, depth, since) {
    super(HouseBatch.geometry(yard), material);
    this.name = 'houses';
    this.isBatchedMesh = true;
    this.since = since; this.made = 0;
    this.before = null;            // told before every picture of it
    this.customDepthMaterial = depth;
    this.castShadow = this.receiveShadow = true;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
    this.colorTexture = null; this._colorsTexture = null;
    this._multiDrawInstances = null;
    this.main = new Draws(); this.sun = new Draws(); this.pool = new Draws();
    this.slots = 0;
    this.at = new Float32Array(SLOTS * 16);
    this._matricesTexture = new THREE.DataTexture(this.at, 128, SLOTS / 32, THREE.RGBAFormat, THREE.FloatType);
    this._matricesTexture.needsUpdate = true;
    this.pick(this.main);
  }

  static geometry(Y) {
    const g = new THREE.BufferGeometry();
    const n = Y.count;
    const at = (A, a, k, norm) => new THREE.BufferAttribute(a.slice(0, n * k), k, norm);
    g.setAttribute('position', at(0, Y.P, 3));
    // The fourth byte of a normal is aLip (buildingKit.js).
    const four = new THREE.InterleavedBuffer(Y.N.slice(0, n * 4), 4);
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(four, 3, 0, true));
    g.setAttribute('aLip', new THREE.InterleavedBufferAttribute(four, 1, 3, false));
    g.setAttribute('uv', at(0, Y.U, 2));
    g.setAttribute('aKind', at(0, Y.K, 4));
    g.setAttribute('aDirt', at(0, Y.D, 4, true));
    g.setAttribute('aWin', at(0, Y.W, 4));
    g.setIndex(new THREE.BufferAttribute(Y.I.slice(0, Y.n), 1));
    // Once it is on the chip nobody asks for it again.
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-1e5, -1e3, -1e5), new THREE.Vector3(1e5, 1e3, 1e5));
    return g;
  }

  pick(d) {
    this._multiDrawStarts = d.starts; this._multiDrawCounts = d.counts; this._multiDrawCount = d.n;
    this._indirectTexture = d.texture;
  }
  onBeforeRender() {
    if (this.before) this.before();
    this.pick(MATTER.uMirrored.value > 0.5 ? this.pool : this.main);
    const t = FIELD.uTime.value - this.made;
    this.since.value = t >= 0 && t < 9 ? t : 9;
  }
  onBeforeShadow() { this.pick(this.sun); }

  begin() { this.made = FIELD.uTime.value; this.slots = 0; for (const d of [this.main, this.sun, this.pool]) { d.n = 0; d.corners = 0; } }

  /** @returns {number} a place for one more piece, or -1: its matrix is in m from `at` on; then the four numbers of the house */
  slot(m, at, a, b, c, d) {
    if (this.slots >= SLOTS) return -1;
    const i = this.slots++, t = this.at, j = i * 16;
    for (let k = 0; k < 16; k++) t[j + k] = m[at + k];
    t[j + 3] = a; t[j + 7] = b; t[j + 11] = c; t[j + 15] = d;
    return i;
  }

  end() {
    this._matricesTexture.needsUpdate = true;
    for (const d of [this.main, this.sun, this.pool]) d.texture.needsUpdate = true;
    this.visible = this.main.n + this.sun.n > 0;
    this.pick(this.main);
  }
}
