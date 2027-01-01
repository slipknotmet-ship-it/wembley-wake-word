/**
 * tools/gorge/mesh.mjs - two million points, of which a phone gets forty thousand.
 *
 * First everything goes that the camera never sees on its way; of the rest, the points that
 * matter least, one after another. What is lost in shape is still in the picture of
 * which way each place faces.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DROP, longShot, shortShot } from './lib.mjs';

// Not among the game's own packages, since the game never needs it: MESHOPT says where it is.
const { MeshoptSimplifier, MeshoptEncoder } = await import(process.env.MESHOPT || 'meshoptimizer');

/** Which cells of a grid `k` points wide are ever in the picture. */
export function seen(G, k = 4) {
  const w = Math.floor((G.W - 1) / k) + 1; const h = Math.floor((G.H - 1) / k) + 1; const n = w * h; const hit = new Uint8Array(n);
  const P = new Float32Array(n * 3); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = j * k * G.W + i * k; const o = (j * w + i) * 3; P[o] = G.X[a]; P[o + 1] = G.Y[a]; P[o + 2] = G.Z[a]; }
  const pw = 700; const ph = 300; const X = new Float32Array(n); const Y = new Float32Array(n); const Q = new Float32Array(n);
  const shots = []; for (let i = 0; i <= 24; i++) shots.push(longShot(i / 24 * 0.94)); for (let i = 0; i <= 4; i++) shots.push(shortShot(i * 0.6));
  for (const s of shots) {
    const [ex, ey, ez] = s.at; let fx = s.to[0] - ex; let fy = s.to[1] - ey; let fz = s.to[2] - ez; let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
    let rx = -fz; let rz = fx; l = Math.hypot(rx, rz); rx /= l; rz /= l; const ux = -rz * fy; const uy = rz * fx - rx * fz; const uz = rx * fy;
    const f = ph / 2 / Math.tan((s.fov + 7) * Math.PI / 360); const Z = new Float32Array(pw * ph); const id = new Int32Array(pw * ph).fill(-1);
    for (let i = 0; i < n; i++) { const a = P[i * 3] - ex; const b = P[i * 3 + 1] - ey; const c = P[i * 3 + 2] - ez; const d = a * fx + b * fy + c * fz; Q[i] = d > 0.05 ? 1 / d : 0; X[i] = pw / 2 + (a * rx + c * rz) * f * Q[i]; Y[i] = ph / 2 - (a * ux + b * uy + c * uz) * f * Q[i]; }
    const tri = (a, b, c, cell) => {
      if (!Q[a] || !Q[b] || !Q[c]) return; const ar = (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]); if (!ar) return; const ia = 1 / ar;
      const x0 = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[c]) - 0.5)); const x1 = Math.min(pw - 1, Math.floor(Math.max(X[a], X[b], X[c]) - 0.5)); const y0 = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[c]) - 0.5)); const y1 = Math.min(ph - 1, Math.floor(Math.max(Y[a], Y[b], Y[c]) - 0.5));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const e0 = ((X[b] - x - 0.5) * (Y[c] - y - 0.5) - (X[c] - x - 0.5) * (Y[b] - y - 0.5)) * ia; const e1 = ((X[c] - x - 0.5) * (Y[a] - y - 0.5) - (X[a] - x - 0.5) * (Y[c] - y - 0.5)) * ia; const e2 = 1 - e0 - e1; if (e0 < 0 || e1 < 0 || e2 < 0) continue; const q = e0 * Q[a] + e1 * Q[b] + e2 * Q[c]; const i = y * pw + x; if (q > Z[i]) { Z[i] = q; id[i] = cell; } }
    };
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i; tri(a, a + w, a + 1, a); tri(a + 1, a + w, a + w + 1, a); }
    for (const v of id) if (v >= 0) hit[v] = 1;
  }
  // And what is next to it, and the whole of the waterline, which the water reads to know where its shore is.
  const out = new Uint8Array(n); const r = 3;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { if (Math.abs(P[(j * w + i) * 3 + 1] + DROP) < 1.2) out[j * w + i] = 1; if (!hit[j * w + i]) continue; for (let y = Math.max(0, j - r); y <= Math.min(h - 1, j + r); y++) for (let x = Math.max(0, i - r); x <= Math.min(w - 1, i + r); x++) out[y * w + x] = 1; }
  let c = 0; for (const v of out) c += v; return { w, h, k, out, share: c / n };
}

/** @returns {{P:Float32Array, UV:Uint16Array, I:Uint32Array}[]} one for each number of triangles asked for */
export async function thin(G, S, targets) {
  await MeshoptSimplifier.ready; await MeshoptEncoder.ready; MeshoptSimplifier.useExperimentalFeatures = true;
  const { W, H } = G; const n = W * H; const P = new Float32Array(n * 3); const A = new Float32Array(n * 2); const ext = 60;
  for (let a = 0; a < n; a++) { P[a * 3] = G.X[a]; P[a * 3 + 1] = G.Y[a]; P[a * 3 + 2] = G.Z[a]; A[a * 2] = (a % W) * G.ds / ext; A[a * 2 + 1] = Math.floor(a / W) * 0.055 / ext; }
  let m = 0; const on = (i, j) => S.out[Math.min(S.h - 1, Math.floor(j / S.k)) * S.w + Math.min(S.w - 1, Math.floor(i / S.k))];
  let I = new Uint32Array((W - 1) * (H - 1) * 6);
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) { if (!on(i, j)) continue; const a = j * W + i; I[m++] = a; I[m++] = a + W; I[m++] = a + 1; I[m++] = a + 1; I[m++] = a + W; I[m++] = a + W + 1; }
  I = I.slice(0, m); const got = [];
  for (const t of targets) {
    const [J, err] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, A, 2, [0.12, 0.12], null, t * 3, 1, ['Prune']);
    I = J; got.push({ J: J.slice(), err });
  }
  return got.map(({ J, err }) => {
    const [remap, unique] = MeshoptEncoder.reorderMesh(J, true, true); const P1 = new Float32Array(unique * 3); const UV = new Uint16Array(unique * 2); 
    for (let a = 0; a < n; a++) { const b = remap[a]; if (b === 0xffffffff) continue; P1[b * 3] = P[a * 3]; P1[b * 3 + 1] = P[a * 3 + 1]; P1[b * 3 + 2] = P[a * 3 + 2]; const i = a % W; const j = (a - i) / W; UV[b * 2] = i; UV[b * 2 + 1] = j; }
    // Fewer faces on the same points, for the smallest phones.
    const [less] = MeshoptSimplifier.simplifyWithAttributes(J, P1, 3, new Float32Array(Array.from(UV, (v, k) => v * (k % 2 ? 0.055 * 1024 / H : G.ds) / ext)), 2, [0.12, 0.12], null, Math.round(J.length * 0.4 / 3) * 3, 1, ["Prune"]);
    return { P: P1, UV, I: J, less, err };
  });
}

/* ------------------------------------------------------------- packing */
const BOX = { at: [-50, -52, -66], size: 110 };      // everything there is fits in it, to under four millimetres
export class Box {
  constructor() { this.parts = []; this.at = 0; this.head = { box: BOX }; }
  /** @returns where it went: [offset, bytes, count, stride] */
  add(buf, count, stride) { const b = MeshoptEncoder.encodeVertexBuffer(new Uint8Array(buf.buffer, buf.byteOffset, count * stride), count, stride); return this.raw(b, count, stride); }
  index(I) { const b = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(I.buffer, I.byteOffset, I.byteLength), I.length, 4); return this.raw(b, I.length, 4); }
  raw(b, count, stride) { const r = [this.at, b.length, count, stride]; this.parts.push(Buffer.from(b)); this.at += b.length; const pad = (4 - this.at % 4) % 4; if (pad) { this.parts.push(Buffer.alloc(pad)); this.at += pad; } return r; }
  save(dir, name) { writeFileSync(join(dir, `${name}.bin`), Buffer.concat(this.parts)); writeFileSync(join(dir, `${name}.json`), JSON.stringify(this.head)); return this.at; }
}
export const pack3 = (P, extra) => { const n = P.length / 3; const o = new Uint16Array(n * 4); for (let i = 0; i < n; i++) { for (let q = 0; q < 3; q++) o[i * 4 + q] = Math.round((P[i * 3 + q] - BOX.at[q]) / BOX.size * 16383); o[i * 4 + 3] = extra ? extra[i] : 0; } return o; };

const HERE = dirname(fileURLToPath(import.meta.url));
/** A picture of numbers 0 to 1, four to a dot, as WebP. */
export function picture(w, h, px, file, quality, work, grey = false) {
  const b = Buffer.alloc(8 + w * h * 4); b.writeUInt32LE(w, 0); b.writeUInt32LE(h, 4); for (let i = 0; i < w * h; i++) { for (let q = 0; q < 3; q++) b[8 + i * 4 + q] = Math.max(0, Math.min(255, Math.round(px[i * 3 + q] * 255))); b[8 + i * 4 + 3] = 255; }
  const raw = join(work, 'pack.raw'); writeFileSync(raw, b); execFileSync('python3', ['-I', join(HERE, '../trees/pictures.py'), 'pack', raw, file, String(quality)]); return readFileSync(file).length;
}

/** A stone with fewer faces, twice: `{P, N, I, few:{P, N, I}}`. Which way it faces is kept from before. */
/** Fewer faces on the points that are there already. */
export const fewer = (P, I, share) => MeshoptSimplifier.simplify(new Uint32Array(I), P, 3, Math.round(I.length / 3 * share) * 3, 1, ['Prune'])[0];
export async function thinShape(M, tris, less) {
  await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
  // Scans come cut open along the seams of their pictures. Stitched up again, they thin evenly.
  const at = new Map(); const to = new Uint32Array(M.P.length / 3); const P = [];
  for (let i = 0; i < to.length; i++) { const k = `${Math.round(M.P[i * 3] * 2e4)},${Math.round(M.P[i * 3 + 1] * 2e4)},${Math.round(M.P[i * 3 + 2] * 2e4)}`; let j = at.get(k); if (j === undefined) { j = P.length / 3; at.set(k, j); P.push(M.P[i * 3], M.P[i * 3 + 1], M.P[i * 3 + 2]); } to[i] = j; }
  const Q = new Float32Array(P); const I = new Uint32Array(M.I.length); let m = 0; for (let i = 0; i < M.I.length; i += 3) { const a = to[M.I[i]]; const b = to[M.I[i + 1]]; const c = to[M.I[i + 2]]; if (a !== b && b !== c && a !== c) { I[m++] = a; I[m++] = b; I[m++] = c; } }
  const all = I.slice(0, m);
  const one = (t) => {
    const [J] = MeshoptSimplifier.simplify(all, Q, 3, t * 3, 1, ['Prune']); const [remap, n] = MeshoptEncoder.reorderMesh(J, true, true); const p = new Float32Array(n * 3); const nn = new Float32Array(n * 3);
    for (let i = 0; i < remap.length; i++) { const b = remap[i]; if (b === 0xffffffff) continue; for (let q = 0; q < 3; q++) p[b * 3 + q] = Q[i * 3 + q]; }
    // By the corner a face has there, so that one big flat face beside three slivers stays flat.
    for (let i = 0; i < J.length; i += 3) { const v = [J[i], J[i + 1], J[i + 2]]; const e = (a, b) => [0, 1, 2].map((q) => p[v[b] * 3 + q] - p[v[a] * 3 + q]); const a = e(0, 1); const b = e(0, 2); const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; for (let k = 0; k < 3; k++) for (let q = 0; q < 3; q++) nn[v[k] * 3 + q] += c[q]; }
    for (let i = 0; i < n; i++) { const l = Math.hypot(nn[i * 3], nn[i * 3 + 1], nn[i * 3 + 2]) || 1; for (let q = 0; q < 3; q++) nn[i * 3 + q] /= l; }
    return { P: p, N: nn, I: J };
  };
  return { ...one(tris), few: one(less) };
}
