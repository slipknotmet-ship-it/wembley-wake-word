/**
 * tools/gorge/stamps.mjs - photographs real cliffs straight on, and keeps how far off every point was.
 *
 *     node --max-old-space-size=3000 stamps.mjs --scans <dir> --work <dir> [name...]
 *
 * <dir> has a folder for each Poly Haven model (glTF as it comes at 1k) with a larger
 * picture of its colours beside it as hi.jpg. What comes out is, for each, a grid of
 * points four centimetres apart: metres toward you, colour, and whether anything was there.
 * wall.mjs presses these into the gorge.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openScan } from '../trees/scan.mjs';
import { canvas, draw } from '../trees/draw.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const SCANS = arg('scans');
const WORK = arg('work');

/** dots: to a metre. turn, tip: how far round from the way it faces on average, and how far from above. */
export const SCANS_USED = {
  coastal_cliff_01: { dots: 25, turn: 0, tip: 0.05 },
  coastal_cliff_02: { dots: 30, turn: 0, tip: 0.05 },
  coastal_cliff_04: { dots: 25, face: [0.06, 1], tip: 0.10 },
  namaqualand_cliff_02: { dots: 32, turn: 0, tip: 0.25 },
  rock_face_01: { dots: 80, turn: 0, tip: 0.25 },
  rock_face_02: { dots: 110, turn: 0, tip: 0.10 },
  mountainside: { dots: 50, turn: 0, tip: 0.0 },
};

function picture(path) {
  const raw = join(WORK, 'open.raw');
  execFileSync('python3', ['-I', join(HERE, '../trees/pictures.py'), 'open', path, raw]);
  const b = readFileSync(raw);
  const w = b.readUInt32LE(0); const h = b.readUInt32LE(4);
  return { w, h, px: new Uint8Array(b.buffer, b.byteOffset + 8, w * h * 4) };
}

/** Fills the pin holes, a ring at a time, from the points round them. */
function heal(w, h, z, rgb, on, rounds) {
  for (let k = 0; k < rounds; k++) {
    const was = on.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (was[i]) continue;
      let n = 0; let d = 0; let r = 0; let g = 0; let b = 0;
      for (const j of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (was[j]) { n++; d += z[j]; r += rgb[j * 3]; g += rgb[j * 3 + 1]; b += rgb[j * 3 + 2]; }
      if (n < 3) continue;
      z[i] = d / n; rgb[i * 3] = r / n; rgb[i * 3 + 1] = g / n; rgb[i * 3 + 2] = b / n; on[i] = 1;
    }
  }
}

const only = process.argv.slice(2).filter((a, i, l) => !a.startsWith('--') && !(l[i - 1] || '').startsWith('--'));
for (const [name, o] of Object.entries(SCANS_USED)) {
  if (only.length && !only.includes(name)) continue;
  const S = openScan(join(SCANS, name, `${name}.gltf`));
  const parts = S.names.flatMap((n) => S.tree(n));
  const img = picture([join(SCANS, name, 'hi.jpg')].find(existsSync));
  let fx = 0; let fz = 0;
  for (const p of parts) for (let i = 0; i < p.nor.length; i += 3) { fx += p.nor[i]; fz += p.nor[i + 2]; }
  if (o.face) [fx, fz] = o.face;
  const a = Math.atan2(fx, fz) + (o.turn || 0);
  const s = Math.sin(a); const c = Math.cos(a); const ct = Math.cos(o.tip); const st = Math.sin(o.tip);
  const eye = [s * ct, st, c * ct]; const right = [c, 0, -s];
  const up = [eye[1] * right[2] - eye[2] * right[1], eye[2] * right[0] - eye[0] * right[2], eye[0] * right[1] - eye[1] * right[0]];
  let x0 = 1e9; let x1 = -1e9; let y0 = 1e9; let y1 = -1e9;
  for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) {
    const x = p.pos[i] * right[0] + p.pos[i + 1] * right[1] + p.pos[i + 2] * right[2];
    const y = p.pos[i] * up[0] + p.pos[i + 1] * up[1] + p.pos[i + 2] * up[2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const k = o.dots; const w = Math.ceil((x1 - x0) * k); const h = Math.ceil((y1 - y0) * k);
  const C = canvas(w, h);
  const M = [right[0] * k, right[1] * k, right[2] * k, -x0 * k, -up[0] * k, -up[1] * k, -up[2] * k, y1 * k, ...eye, 0];
  for (const p of parts) draw(C, p, M, { img, uvAt: p.uvAt });
  heal(w, h, C.z, C.rgb, C.on, 6);
  const head = new Float32Array([w, h, k, 0]);
  writeFileSync(join(WORK, `stamp_${name}.raw`), Buffer.concat([Buffer.from(head.buffer), Buffer.from(C.z.buffer), Buffer.from(C.rgb.buffer), Buffer.from(C.on.buffer)]));
  let n = 0; for (const v of C.on) n += v;
  console.log(name, `${w}x${h}`, `${(w / k).toFixed(1)} x ${(h / k).toFixed(1)} m`, `${(100 * n / w / h).toFixed(0)}% there`);
}
