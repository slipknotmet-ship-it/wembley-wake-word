/**
 * EMEEM - where the sidewalks are, without a browser.
 *
 * Goes through a few thousand chunks of the road and of every level's country and asks of each
 * slab what can be worked out: that it keeps inside its chunk and inside the town, that its
 * mesh faces the sky and lies where the feet find it, that no kerb is steeper than a run
 * down it can follow, and that it is the same slab every time.
 *
 * Usage: node tools/streets-node.mjs
 */
import * as THREE from 'three';
import { createStreets, planAt, insideOf, HIGH, SIDE, ROUND, ALLEY, STREETS, CROSS, NEAR_END } from '../src/world/streets.js';
import { inFallsVoid, waterAt, groundMix, biomeMix, CITY } from '../src/world/biome.js';
import { wayAt, wayOn, FRONT } from '../src/world/way.js';

const fails = [];
const ok = (label, cond, detail = '') => { console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`); if (!cond) fails.push(label); };
const ROAD = { weather: 'seasons', time: 'day', road: true }, LEVEL = { weather: 'clear', time: 'day' };
const CS = 32;

const plans = [];
for (const env of [ROAD, LEVEL]) for (let cz = -140; cz <= 0; cz++) for (let cx = -6; cx <= 6; cx++) { const s = planAt(cx, cz, env); if (s) plans.push([env, s]); }
ok('there are sidewalks in every city of the first four', [-376, -760, -1144, -1528].every((z) => plans.some(([, s]) => Math.abs(s.cz * CS + 16 - z) < 40)), `${plans.length} slabs`);
ok('most of them are whole', plans.filter(([, s]) => s.near - s.far > 28).length > plans.length * 0.5, `${plans.filter(([, s]) => s.near - s.far > 28).length} of ${plans.length}`);

let out = 0, wet = 0, drop = 0, front = 0;
for (const [env, s] of plans) {
  if (s.far < 0.5 || s.near > 31.5) out++;
  for (let i = 0; i < 60; i++) {
    const qx = 6 + Math.random() * 20, qz = s.far + Math.random() * (s.near - s.far);
    if (insideOf(s, qx, qz) < 0) continue;
    const x = s.cx * CS + qx, z = s.cz * CS + qz;
    if (waterAt(x, z) > 0) wet++;
    if (inFallsVoid(x, z, 0.3)) drop++;
    if (wayOn(x, z, env)) { const w = wayAt(x, z, { r: 0, on: 0, town: 0, park: 0 }); if (w.town < FRONT + 0.2 || w.park > -0.5) front++; }
  }
}
ok('each keeps inside its own chunk', out === 0, `${out} do not`);
ok('none lies in water, over the drop, on the promenade or in the park', wet + drop + front === 0, `${wet}, ${drop}, ${front}`);

const group = new THREE.Group(), st = createStreets(new THREE.MeshBasicMaterial(), group);
let steep = 0, off = 0, down = 0, holes = 0, high = 0, tris = 0, bad = 0, ends = 0, edge = 0;
const pick = plans.filter((_, i) => i % 9 === 0);
for (const [env, s0] of pick) {
  const s = st.lay(s0.cx, s0.cz, env);
  if (JSON.stringify({ ...s, slot: 0, ends: 0 }) !== JSON.stringify({ ...s0, slot: 0 })) bad++;
  // And on which sides the town ends, by asking for its four neighbours.
  const open = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([x, z], i) => (planAt(s.cx + x, s.cz + z, env) ? 0 : 1 << i)).reduce((a, b) => a + b); if (open !== s.ends) ends++; if (open) edge++;
  s.alley = [0, 12, 16, 18.4][Math.abs(s.cx * 7 + s.cz) % 4];
  st.finish(s);
  st.fill(s.cx * CS + 16, s.cz * CS + 20, { free: true, far: 1000, tan: 2, cutZ: -Infinity });
  const g = st.mesh.geometry, P = g.attributes.position.array, I = g.index.array, n = g.drawRange.count;
  tris = Math.max(tris, n / 3);
  let area = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromArray(P, I[i] * 3); b.fromArray(P, I[i + 1] * 3).sub(a); c.fromArray(P, I[i + 2] * 3).sub(a);
    const up = b.cross(c);
    if (up.y < -1e-4) down++;
    area += up.y / 2;
  }
  const whole = 2 * SIDE * (s.near - s.far) - (4 - Math.PI) * ROUND * ROUND;
  if (Math.abs(area - whole) > whole * 0.004) holes++;
  // Where the picture is and where the feet are, on everything that is not the slope of the kerb itself.
  const EACH = P.length / 3 / 64;      // four rings of it, and the middle
  for (let i = 0; i < P.length / 3; i++) { /* only this slab's corners */ if (i < s.slot * EACH || i >= (s.slot + 1) * EACH) continue; const k = i - s.slot * EACH; if (k < 3 * (EACH - 1) / 4) continue; const y = st.heightAt(P[i * 3], P[i * 3 + 2]); if (Math.abs(y - P[i * 3 + 1]) > 0.012) off++; if (P[i * 3 + 1] > HIGH + 1e-4) high++; }
  // Down it at full speed, 120 times a second, every which way.
  for (let k = 0; k < 40; k++) {
    const t = Math.random() * 6.283, x0 = s.cx * CS + 16 + (Math.random() - 0.5) * 24, z0 = s.cz * CS + 16 + (Math.random() - 0.5) * 30, v = 14 / 120;
    let was = st.heightAt(x0, z0);
    for (let i = 1; i < 120; i++) { const y = st.heightAt(x0 + Math.cos(t) * v * i, z0 + Math.sin(t) * v * i); steep = Math.max(steep, Math.abs(y - was)); was = y; }
  }
  st.drop(s.cx, s.cz);
}
ok('a slab is the same whenever it is asked for', bad === 0);
ok('and it knows on which sides the town ends', ends === 0 && edge > 5 && edge < pick.length, `${edge} of ${pick.length} lie at an end of it, ${ends} wrong`);
ok('its mesh faces the sky and has no holes', down === 0 && holes === 0, `${down} turned over, ${holes} with gaps, ${tris} triangles each`);
ok('what the picture shows is what the feet find, to a centimetre', off === 0 && high === 0, `${off} corners off`);
ok('at 14 m/s no step down a kerb is as high as the 0.1 m that would leave you in the air', steep < 0.1, `${steep.toFixed(3)} m`);
ok('nothing is left when they are gone', st.plans().length === 0 && st.left() === 64 && STREETS.uPlan.value.every((v) => v === 0));
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed');
process.exit(fails.length ? 1 : 0);
