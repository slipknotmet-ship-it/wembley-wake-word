/**
 * tools/gorge/bake.mjs - makes public/assets/gorge out of scans of real cliffs.
 *
 *     node --max-old-space-size=6000 bake.mjs --scans <dir> --work <dir> --out <dir> [--quick] [--looks <dir>]
 *
 * `--scans`  a folder for each Poly Haven model named in stamps.mjs and stones.mjs
 * `--work`   somewhere to keep what was worked out on the way
 * `--quick`  a quarter of the points, to look at the shape of it
 *
 * Needs the npm package meshoptimizer beside it (any 1.x) and Python with Pillow.
 */
import { existsSync, mkdirSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { longShot, shortShot, mix, clamp, smooth } from './lib.mjs';
import { makeWall, facing, evenOut } from './wall.mjs';
import { fill, lightWall } from './light.mjs';
import { paint } from './paint.mjs';
import { seen, thin, Box, pack3, picture } from './mesh.mjs';
import { look, wallMesh, curtain, water } from './see.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const has = (n) => process.argv.includes(`--${n}`);
const SCANS = arg('scans'); const WORK = arg('work'); const OUT = arg('out'); const quick = has('quick');
const t0 = Date.now(); const say = (...m) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...m);
mkdirSync(WORK, { recursive: true }); mkdirSync(OUT, { recursive: true });
if (!existsSync(join(WORK, 'stamp_mountainside.raw'))) execFileSync(process.execPath, ['--max-old-space-size=3000', join(HERE, 'stamps.mjs'), '--scans', SCANS, '--work', WORK], { stdio: 'inherit' });

const W = quick ? 1024 : 2048; const H = W / 2;
const first = makeWall(WORK, 1024, 512); const G = makeWall(WORK, W, H, evenOut(first, W, H)); const F = facing(G); say('wall');
let extra = { trees: [], solids: [], save() {} };
const S = seen(G, quick ? 2 : 4); say(`${(S.share * 100).toFixed(0)}% of it is ever seen`);
if (existsSync(join(HERE, 'stones.mjs'))) { const { dress } = await import('./stones.mjs'); extra = await dress({ G, F, scans: SCANS, work: WORK, quick, S }); say('stones and trees'); }
const V = fill(G, F, extra.trees, extra.solids); const L = lightWall(G, F, V, quick); say('light');
const pic = paint(G, F, L); say('paint');

if (has('looks')) {
  const dir = arg('looks'); const m = [wallMesh(G, F, pic, L, quick ? 1 : 2), ...(extra.meshes ? extra.meshes(V, L) : []), curtain(), water()];
  [longShot(0.05), longShot(0.3), longShot(0.55), longShot(0.85), shortShot(0.1), shortShot(1.3)].forEach((s, i) => look(s, m, join(dir, `s${i}.webp`), 844, 390, WORK)); say('looked');
}

/* the shape */

const lods = await thin(G, S, [66000]); const box = new Box();
box.head.wall = lods.map((l) => { say(`${l.I.length / 3} triangles, ${l.P.length / 3} points, off by ${(l.err * 100).toFixed(1)} cm of ${60}`); const n = l.P.length / 3; return { p: box.add(pack3(l.P), n, 8), uv: box.add(l.UV, n, 4), i: box.index(l.I), few: box.index(l.less) }; })[0];
box.head.grid = [W, H];
// Which way is out of the wall, every so often along it.
box.head.out = Array.from({ length: 129 }, (_, k) => { const i = Math.round(k / 128 * (W - 1)); return +Math.atan2(G.line.nz[i], G.line.nx[i]).toFixed(4); });
box.head.long = G.LEN; extra.save(box, V, L, pic); say('light on the stones');

/* the pictures */
const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);
{ const n = W * H; const C = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) C[i] = srgb(pic.rgb[i]); say('colour', picture(W, H, C, join(OUT, 'wall_d.webp'), 62, WORK)); }
{ // Which way it faces, in two numbers: from straight out of the wall, flattened like a map of half a globe and a bit.
  const n = W * H; const M = new Float32Array(n * 3); const { N } = F;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = j * W + i; const nx = G.line.nx[i]; const nz = G.line.nz[i]; const o = N[a * 3] * nx + N[a * 3 + 2] * nz; const s = N[a * 3] * nz - N[a * 3 + 2] * nx; const k = 1 / (1 + Math.max(-0.35, o)); M[a * 3] = 0.5 + s * k / 3; M[a * 3 + 1] = 0.5 + N[a * 3 + 1] * k / 3; M[a * 3 + 2] = pic.hollow[a]; }
  say('facing', picture(W, H, M, join(OUT, 'wall_n.webp'), 52, WORK)); }
const halfOf = (src, k = 2) => { const w = W / k; const h = H / k; const o = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let v = 0; for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) v += src[(j * k + y) * W + i * k + x]; o[j * w + i] = v / k / k; } return o; };
{ const w = W / 2; const h = H / 2; const a = halfOf(pic.wet); const b = halfOf(pic.moss); const c = halfOf(G.loose); const d = halfOf(pic.kind); const M = new Float32Array(w * h * 3); for (let i = 0; i < w * h; i++) { M[i * 3] = a[i]; M[i * 3 + 1] = b[i]; M[i * 3 + 2] = c[i] > 0.5 ? c[i] : mix(d[i] * 0.42, 0.5, c[i] * 2); } say('what grows and runs', picture(w, h, M, join(OUT, 'wall_w.webp'), 40, WORK)); }
{ const M = new Float32Array(L.L.length); for (let i = 0; i < M.length; i += 3) { M[i] = L.L[i]; M[i + 1] = Math.sqrt(clamp(L.L[i + 1])); M[i + 2] = Math.sqrt(clamp(L.L[i + 2] * 2)); } say('light', picture(L.w, L.h, M, join(OUT, 'wall_l.webp'), 62, WORK)); }
box.save(OUT, 'gorge');
for (const f of readdirSync(OUT)) say(f, statSync(join(OUT, f)).size);
