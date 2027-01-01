/** tools/gorge/see.mjs - a quick look at the gorge from where the camera stands, without a browser. */
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUN, clamp } from './lib.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const film = (v) => { const c = v * 1.0; return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14)) ** (1 / 2.2); };

/** draws meshes {P, I, shade(tri, e0, e1, e2, out)} */
export function look(shot, meshes, file, w = 844, h = 390, work = '/tmp') {
  const [ex, ey, ez] = shot.at; let fx = shot.to[0] - ex; let fy = shot.to[1] - ey; let fz = shot.to[2] - ez; let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
  let rx = -fz; let rz = fx; l = Math.hypot(rx, rz); rx /= l; rz /= l; const ux = -rz * fy; const uy = rz * fx - rx * fz; const uz = rx * fy; // right x forward
  const k = h / 2 / Math.tan(shot.fov * Math.PI / 360);
  const Z = new Float32Array(w * h); const out = [0, 0, 0]; const R = Buffer.alloc(8 + w * h * 4); R.writeUInt32LE(w, 0); R.writeUInt32LE(h, 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = 8 + (y * w + x) * 4; R[o] = 120 + y * 0.2; R[o + 1] = 150 + y * 0.18; R[o + 2] = 195; R[o + 3] = 255; }
  for (const M of meshes) {
    const n = M.P.length / 3; const X = new Float32Array(n); const Y = new Float32Array(n); const Q = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = M.P[i * 3] - ex; const b = M.P[i * 3 + 1] - ey; const c = M.P[i * 3 + 2] - ez; const d = a * fx + b * fy + c * fz; Q[i] = d > 0.1 ? 1 / d : 0; X[i] = w / 2 + (a * rx + c * rz) * k * Q[i]; Y[i] = h / 2 - (a * ux + b * uy + c * uz) * k * Q[i]; }
    for (let t = 0; t < M.I.length; t += 3) {
      const a = M.I[t]; const b = M.I[t + 1]; const c = M.I[t + 2]; if (!Q[a] || !Q[b] || !Q[c]) continue;
      const ar = (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]); if (!M.both && ar >= 0) continue; if (ar === 0) continue; const ia = 1 / ar;
      const x0 = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[c]) - 0.5)); const x1 = Math.min(w - 1, Math.floor(Math.max(X[a], X[b], X[c]) - 0.5)); const y0 = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[c]) - 0.5)); const y1 = Math.min(h - 1, Math.floor(Math.max(Y[a], Y[b], Y[c]) - 0.5));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5; const py = y + 0.5; let e0 = ((X[b] - px) * (Y[c] - py) - (X[c] - px) * (Y[b] - py)) * ia; let e1 = ((X[c] - px) * (Y[a] - py) - (X[a] - px) * (Y[c] - py)) * ia; let e2 = 1 - e0 - e1; if (e0 < 0 || e1 < 0 || e2 < 0) continue;
        e0 *= Q[a]; e1 *= Q[b]; e2 *= Q[c]; const q = e0 + e1 + e2; const i = y * w + x; if (q <= Z[i]) continue; e0 /= q; e1 /= q; e2 /= q;
        if (M.shade(a, b, c, e0, e1, e2, out, ex, ey, ez, x, y) === false) continue;
        Z[i] = q; const o = 8 + i * 4; R[o] = film(out[0]) * 255; R[o + 1] = film(out[1]) * 255; R[o + 2] = film(out[2]) * 255;
      }
    }
  }
  const raw = join(work, 'see.raw'); writeFileSync(raw, R); execFileSync('python3', ['-I', join(HERE, '../trees/pictures.py'), 'pack', raw, file, '90']);
}
/** The wall as it is, every `k`th point. */
export function wallMesh(G, F, pic, light, k = 3) {
  const w = Math.floor((G.W - 1) / k) + 1; const h = Math.floor((G.H - 1) / k) + 1; const P = new Float32Array(w * h * 3); const I = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = j * k * G.W + i * k; const o = (j * w + i) * 3; P[o] = F.X[a]; P[o + 1] = G.Y[a]; P[o + 2] = F.Z[a]; }
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i; I.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  return { P, I, both: true, shade(a, b, c, e0, e1, e2, out, ex, ey, ez) {
    const u = ((a % w) * e0 + (b % w) * e1 + (c % w) * e2) * k; const v = (Math.floor(a / w) * e0 + Math.floor(b / w) * e1 + Math.floor(c / w) * e2) * k;
    const q = Math.min(G.H - 1, Math.round(v)) * G.W + Math.min(G.W - 1, Math.round(u)); const n = F.N; const m = (Math.min(light.h - 1, v >> 1) * light.w + Math.min(light.w - 1, u >> 1)) * 3;
    const nl = Math.max(0, n[q * 3] * SUN[0] + n[q * 3 + 1] * SUN[1] + n[q * 3 + 2] * SUN[2]); const sun = light.L[m] * nl * 3.6; const sky = light.L[m + 1] * 3.2; const bo = light.L[m + 2] * 2.0;
    let vx = ex - F.X[q]; let vy = ey - G.Y[q]; let vz = ez - F.Z[q]; const l = Math.hypot(vx, vy, vz); vx /= l; vy /= l; vz /= l; const nv = n[q * 3] * vx + n[q * 3 + 1] * vy + n[q * 3 + 2] * vz; const ry = 2 * nv * n[q * 3 + 1] - vy; const gl = pic.wet[q] * (0.04 + 0.9 * (1 - clamp(nv)) ** 5) * clamp(ry * 1.5) * light.L[m + 1] * 2.2;
    out[0] = pic.rgb[q * 3] * (sun * 1.0 + sky * 0.80 + bo * 0.80) + gl; out[1] = pic.rgb[q * 3 + 1] * (sun * 0.93 + sky * 0.95 + bo * 0.68) + gl; out[2] = pic.rgb[q * 3 + 2] * (sun * 0.80 + sky * 1.20 + bo * 0.50) + gl; return true;
  } };
}
export const curtain = () => { const P = []; const I = []; const n = 12; for (let j = 0; j <= n; j++) for (let i = 0; i <= 4; i++) P.push((i / 4 - 0.5) * 14, -46 * j / n, 0.2); for (let j = 0; j < n; j++) for (let i = 0; i < 4; i++) { const a = j * 5 + i; I.push(a, a + 1, a + 5, a + 1, a + 6, a + 5); } return { P: new Float32Array(P), I, both: true, shade(a, b, c, e0, e1, e2, out) { const v = (Math.floor(a / 5) * e0 + Math.floor(b / 5) * e1 + Math.floor(c / 5) * e2) / n; out[0] = 0.5 + v * 0.2; out[1] = 0.6 + v * 0.2; out[2] = 0.68 + v * 0.2; return true; } }; };
export const water = () => ({ P: new Float32Array([-40, -46, 20, 40, -46, 20, 40, -46, -60, -40, -46, -60]), I: [0, 1, 2, 0, 2, 3], both: true, shade(a, b, c, e0, e1, e2, out) { out[0] = 0.03; out[1] = 0.08; out[2] = 0.085; return true; } });
