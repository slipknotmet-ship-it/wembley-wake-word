/**
 * tools/trees/scan.mjs - reads one tree out of a Poly Haven glTF, a piece at a time.
 *
 * These files run to a gigabyte, and there are three trees in each. Nothing is
 * opened whole: every list of numbers is read from its own place in the file,
 * and dropped again when the tree is done.
 */
import { openSync, readSync, closeSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

/** @returns {{names:string[], tree:(name:string) => Array<{mat:string, pos:Float32Array, nor:Float32Array, uv:Float32Array|null, idx:Uint32Array|Uint16Array, uvAt:number[]}>}} */
export function openScan(path) {
  const doc = JSON.parse(readFileSync(path, 'utf8'));
  const file = join(dirname(path), doc.buffers[0].uri);
  const list = (i) => {
    const a = doc.accessors[i];
    const v = doc.bufferViews[a.bufferView];
    const T = TYPES[a.componentType];
    const n = a.count * COUNT[a.type];
    if (v.byteStride && v.byteStride !== COUNT[a.type] * T.BYTES_PER_ELEMENT) throw new Error('an interleaved scan: not one of those yet');
    const buf = new ArrayBuffer(n * T.BYTES_PER_ELEMENT);
    const fd = openSync(file, 'r');
    let at = (v.byteOffset || 0) + (a.byteOffset || 0);
    let done = 0;
    while (done < buf.byteLength) {
      const part = Math.min(buf.byteLength - done, 1 << 27);
      const got = readSync(fd, new Uint8Array(buf, done, part), 0, part, at);
      if (!got) throw new Error('the scan ends too soon');
      done += got; at += got;
    }
    closeSync(fd);
    return new T(buf);
  };
  const uvAt = (m) => {
    const t = m.pbrMetallicRoughness?.baseColorTexture?.extensions?.KHR_texture_transform;
    return t ? [...(t.scale || [1, 1]), ...(t.offset || [0, 0])] : [1, 1, 0, 0];
  };
  return {
    doc,
    names: doc.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name),
    tree(name) {
      const node = doc.nodes.find((n) => n.name === name);
      if (node.rotation || node.scale || node.matrix) throw new Error(`${name} has been turned or stretched`);
      return doc.meshes[node.mesh].primitives.map((p) => {
        const m = doc.materials[p.material];
        return { mat: m.name, pos: list(p.attributes.POSITION), nor: list(p.attributes.NORMAL), uv: p.attributes.TEXCOORD_0 === undefined ? null : list(p.attributes.TEXCOORD_0), idx: list(p.indices), uvAt: uvAt(m) };
      });
    },
  };
}

/** Which piece every point belongs to, where a piece is whatever hangs together. Points in the same place count as one. */
export function pieces(pos, idx) {
  const n = pos.length / 3;
  const up = new Int32Array(n);
  for (let i = 0; i < n; i++) up[i] = i;
  const top = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const join2 = (a, b) => { a = top(a); b = top(b); if (a !== b) { if (a < b) up[b] = a; else up[a] = b; } };
  for (let i = 0; i < idx.length; i += 3) { join2(idx[i], idx[i + 1]); join2(idx[i], idx[i + 2]); }
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] * 5e3)},${Math.round(pos[i * 3 + 1] * 5e3)},${Math.round(pos[i * 3 + 2] * 5e3)}`;
    const j = seen.get(k);
    if (j === undefined) seen.set(k, i); else join2(i, j);
  }
  const id = new Int32Array(n);
  const names = new Map();
  for (let i = 0; i < n; i++) { const t = top(i); let k = names.get(t); if (k === undefined) { k = names.size; names.set(t, k); } id[i] = k; }
  return { id, count: names.size };
}
