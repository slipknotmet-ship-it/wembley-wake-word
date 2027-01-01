/**
 * tools/trees/draw.mjs - photographs a scan, straight on and without perspective.
 *
 * A picture here is a set of lists: what colour is in front, which way it faces,
 * how far off it is, and how many leaves lie on top of one another there, which
 * is how much light gets through. It is drawn several times too large and then
 * brought down, and nothing outside the leaves ever bleeds into them.
 */
export function canvas(w, h) {
  return {
    w, h, z: new Float32Array(w * h).fill(-1e9), rgb: new Uint8Array(w * h * 3), nor: new Int8Array(w * h * 3), deep: new Uint8Array(w * h), on: new Uint8Array(w * h), wood: new Uint8Array(w * h),
  };
}

/**
 * @param {object} C canvas
 * @param {object} p a piece of a scan: pos, nor, uv, idx
 * @param {Float64Array|number[]} M rows of the camera: x right, y down, z toward the eye, each with its offset; 12 numbers
 * @param {{img:{w:number,h:number,px:Uint8Array}, cut?:boolean, tone?:number[], tris?:Uint8Array, warp?:Float32Array, warpN?:Float32Array, wood?:number, uvAt?:number[]}} o
 *   warp - the points somewhere else than where the scan has them
 *   tris - 1 for each triangle that is wanted
 */
export function draw(C, p, M, o) {
  const P = o.warp || p.pos;
  const N = o.warpN || p.nor;
  const { idx, uv } = p;
  const { w, h, z, rgb, nor, deep, on, wood } = C;
  const { img } = o;
  const [su, sv, ou, ov] = o.uvAt || [1, 1, 0, 0];
  const tone = o.tone || [1, 1, 1];
  const n = idx.length / 3;
  // All the points once, and not six times over.
  const nv = P.length / 3;
  const X = new Float32Array(nv);
  const Y = new Float32Array(nv);
  const Z = new Float32Array(nv);
  for (let i = 0, j = 0; i < nv; i++, j += 3) {
    const a = P[j]; const b = P[j + 1]; const c = P[j + 2];
    X[i] = M[0] * a + M[1] * b + M[2] * c + M[3];
    Y[i] = M[4] * a + M[5] * b + M[6] * c + M[7];
    Z[i] = M[8] * a + M[9] * b + M[10] * c + M[11];
  }
  for (let t = 0; t < n; t++) {
    if (o.tris && !o.tris[t]) continue;
    const a = idx[t * 3]; const b = idx[t * 3 + 1]; const c = idx[t * 3 + 2];
    const x0 = X[a]; const y0 = Y[a]; const x1 = X[b]; const y1 = Y[b]; const x2 = X[c]; const y2 = Y[c];
    const ar = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (ar === 0 || ar !== ar) continue;
    const lx = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)); const hx = Math.min(w - 1, Math.floor(Math.max(x0, x1, x2) - 0.5));
    const ly = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)); const hy = Math.min(h - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
    if (lx > hx || ly > hy) continue;
    const ia = 1 / ar;
    const A = [a, b, c];
    for (let y = ly; y <= hy; y++) {
      for (let x = lx; x <= hx; x++) {
        const px = x + 0.5; const py = y + 0.5;
        const e0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) * ia;
        const e1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) * ia;
        const e2 = 1 - e0 - e1;
        if (e0 < 0 || e1 < 0 || e2 < 0) continue;
        let q = 0;
        if (uv) {
          let u = (uv[a * 2] * e0 + uv[b * 2] * e1 + uv[c * 2] * e2) * su + ou;
          let v = (uv[a * 2 + 1] * e0 + uv[b * 2 + 1] * e1 + uv[c * 2 + 1] * e2) * sv + ov;
          u -= Math.floor(u); v -= Math.floor(v);
          q = (Math.min(img.h - 1, (v * img.h) | 0) * img.w + Math.min(img.w - 1, (u * img.w) | 0)) * 4;
          if (o.cut && img.px[q + 3] < 128) continue;
        }
        const i = y * w + x;
        if (deep[i] < 255) deep[i]++;
        const d = Z[a] * e0 + Z[b] * e1 + Z[c] * e2;
        if (d <= z[i]) continue;
        z[i] = d; on[i] = 1; wood[i] = o.wood || 0;
        rgb[i * 3] = Math.min(255, img.px[q] * tone[0]); rgb[i * 3 + 1] = Math.min(255, img.px[q + 1] * tone[1]); rgb[i * 3 + 2] = Math.min(255, img.px[q + 2] * tone[2]);
        let nx = 0; let ny = 0; let nz = 0;
        for (let k = 0; k < 3; k++) { const g = A[k] * 3; const f = k === 0 ? e0 : k === 1 ? e1 : e2; nx += N[g] * f; ny += N[g + 1] * f; nz += N[g + 2] * f; }
        // A leaf has two sides, and the one that faces us is the one we see.
        let s = 127 / (Math.hypot(nx, ny, nz) || 1);
        if (M[8] * nx + M[9] * ny + M[10] * nz < 0) s = -s;
        nor[i * 3] = nx * s; nor[i * 3 + 1] = ny * s; nor[i * 3 + 2] = nz * s;
      }
    }
  }
}

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) LIN[i] = ((i / 255 + 0.055) / 1.055) ** 2.4 * (i > 10 ? 1 : 0) + (i > 10 ? 0 : i / 255 / 12.92);
export const lin = (b) => LIN[b];
export const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055));

/**
 * Brings it down by k. Colour is averaged as light and only over what is there.
 * @returns {{w:number,h:number,rgb:Float32Array,nor:Float32Array,a:Float32Array,deep:Float32Array,z:Float32Array,wood:Float32Array}}
 */
export function shrink(C, k) {
  const w = Math.floor(C.w / k); const h = Math.floor(C.h / k);
  const R = { w, h, rgb: new Float32Array(w * h * 3), nor: new Float32Array(w * h * 3), a: new Float32Array(w * h), deep: new Float32Array(w * h), z: new Float32Array(w * h), wood: new Float32Array(w * h) };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * w + x;
      let n = 0; let d = 0; let zz = 0; let wd = 0;
      for (let j = 0; j < k; j++) {
        for (let i = 0; i < k; i++) {
          const s = (y * k + j) * C.w + x * k + i;
          if (!C.on[s]) continue;
          n++; d += C.deep[s]; zz += C.z[s]; wd += C.wood[s];
          for (let c = 0; c < 3; c++) { R.rgb[o * 3 + c] += LIN[C.rgb[s * 3 + c]]; R.nor[o * 3 + c] += C.nor[s * 3 + c]; }
        }
      }
      if (!n) continue;
      R.a[o] = n / (k * k); R.deep[o] = d / n; R.z[o] = zz / n; R.wood[o] = wd / n;
      const l = Math.hypot(R.nor[o * 3], R.nor[o * 3 + 1], R.nor[o * 3 + 2]) || 1;
      for (let c = 0; c < 3; c++) { R.rgb[o * 3 + c] /= n; R.nor[o * 3 + c] /= l; }
    }
  }
  return R;
}
