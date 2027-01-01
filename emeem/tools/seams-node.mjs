/**
 * The borders of the road, checked in plain node: no browser, no GPU.
 *
 *   node tools/seams-node.mjs
 *
 * world/coast.js lays the sea beside the dry beaches and world/way.js says where the wall, the
 * promenade and the park run. Both are numbers only, so what they promise can be measured: water
 * where it belongs and nowhere else, one way through that is always dead ahead, and a level that
 * knows nothing of any of it. What it looks like is tools/seams.mjs's business.
 */
import { CONFIG } from '../src/core/config.js';
import { BEACH, CITY, FOREST, MOUNTAIN, biomeAt, waterAt, waterNear, bandWarp, carSpot, CAR_ROWS } from '../src/world/biome.js';
import { COVE_FROM, beachIndex, coveSide, coveAt, coveField, coveCentreZ, wetAt, shoreNear, waterBy } from '../src/world/coast.js';
import { HALF, farTown } from '../src/world/farTown.js';
import { FRONT, GATES, GATE_HALF, OPENINGS, OPEN_HALF, PARK_AT, RAIL_H, WALL_H, layMix, pathX, pathHalf, placeAt, riseAt, roomFor, wayAt, wayOn } from '../src/world/way.js';
import { SEASONS, lakeFrozen, newSky, skyOver } from '../src/core/seasons.js';

const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label);
};
const road = { weather: SEASONS, time: 'day' };
const levels = ['clear', 'rain', 'snow', 'fog'].map((weather) => ({ weather, time: 'day' }));
const END = -4300;

console.log('\nTHE SEA');
{
  const sides = [];
  let wrong = 0; let near = 1e9; let far = 0;
  for (let r = 2; r < 11; r++) {
    const s = coveSide(r);
    if (r % 3 === 0) { if (s) wrong++; continue; }
    if (!s) { wrong++; continue; }
    sides.push(s);
    for (let on = -28; on <= 30; on += 2) {
      let x = 0; while (wetAt(s * x, coveCentreZ(r) - on, road) <= 0 && x < 200) x += 0.25;
      near = Math.min(near, x); far = Math.max(far, x);
      for (let k = 1; k < 60; k++) if (wetAt(-s * k * 4, coveCentreZ(r) - on, road) > 0) wrong++;
    }
  }
  ok('every beach past the landing has water: a lake, or the sea along one side and one side only', wrong === 0, `${sides.length} coves`);
  ok('left and right by turns', sides.every((s, i) => !i || s === -sides[i - 1]), sides.map((s) => (s > 0 ? 'right' : 'left')).join(' '));
  ok('it begins a good way from the middle of the road, and not too far to be seen', near >= 18 && far <= 36, `${near} to ${far} m, ${COVE_FROM} meant`);
  let middle = 0;
  for (let z = -576; z > END; z -= 1) for (let x = -16; x <= 16; x += 4) { const r = beachIndex(z); if (wetAt(x, z, road) > 0 && r % 3) middle++; }
  ok('nobody who keeps to the road has to swim in it', middle === 0);
  let early = 0; let inLevel = 0; let same = 0;
  for (let z = 0; z > END; z -= 3) for (let x = -150; x <= 150; x += 9) {
    if (z > -900 && coveAt(z, road) && coveField(x, z, coveAt(z, road)) > 0) early++;
    for (const env of levels) { if (wetAt(x, z, env) !== waterAt(x, z)) inLevel++; if (shoreNear(x, z, 2, env) !== waterNear(x, z, 2)) inLevel++; }
    const r = beachIndex(z);
    if (!coveAt(z, road) && r % 3 === 0) { const n = r / 3; if (wetAt(x, z, road) !== (lakeFrozen(n, road) ? 0 : waterAt(x, z))) same++; }
  }
  ok('there is none before the second beach past the falls', early === 0);
  ok('a level has its lakes and nothing else, to the last digit', inLevel === 0);
  ok('and on the road the lakes are what they were', same === 0);
  const by = { x: 0, z: 0, n: 0, side: 0, r: 0 };
  let lost = 0;
  for (let z = 0; z > END; z -= 7) { waterBy(z, road, by); if (Math.abs(by.z - z) > 1153 / 2 + 1) lost++; }
  ok('the nearest water is always a near one', lost === 0);
  let town = 0;
  const w = {};
  for (let z = -576; z > END; z -= 2) for (let x = -150; x <= 150; x += 3) if (wayAt(x, z, w).town > 0 && w.on < PARK_AT && wetAt(x, z, road) > 0) town++;
  ok('the sea stays on its own side of the wall', town === 0);
}

console.log('\nTHE TOWN ACROSS THE SAND');
{
  const { at, tint, more } = farTown();
  // What you see at a height over the ground, all along: is there always a triangle?
  const covered = (x, y) => { for (let i = 0; i < at.length; i += 9) { const s = (a, b) => (at[i + b * 3] - at[i + a * 3]) * (y - at[i + a * 3 + 1]) - (at[i + b * 3 + 1] - at[i + a * 3 + 1]) * (x - at[i + a * 3]); const a = s(0, 1), b = s(1, 2), c = s(2, 0); if ((a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0)) return true; } return false; };
  let holes = 0, rows = new Set(), last = -1, back = 0, paler = true; const air = {};
  for (let x = -HALF + 2; x < HALF - 2; x += 0.7) for (const y of [0.3, 3, 7.5, 11]) if (!covered(x, y)) holes++;
  for (let i = 2, j = 0; i < at.length; i += 3, j += 3) { rows.add(at[i]); if (at[i] < last) back++; last = at[i]; air[at[i]] = more[j]; }
  const order = [...rows].sort((a, b) => a - b); order.forEach((r, i) => { if (i && air[r] > air[order[i - 1]] + 1e-9) paler = false; });
  ok('a mass and not a row: you see through it nowhere', holes === 0, `${HALF * 2} m of it, ${at.length / 9} triangles`);
  ok('drawn from the back to the front, and the farther the paler', back === 0 && paler && rows.size >= 8, `${rows.size} rows, air ${order.map((r) => air[r].toFixed(2)).join(' ')}`);
  ok('a colour and a middle for every corner', tint.length === at.length && more.length === at.length);
}

console.log('\nTHE WALL, THE FRONT AND THE PARK');
{
  const step = CONFIG.player.walkSpeed * 1.6 / 120;
  let worst = 0; let high = 0; let straight = 0;
  for (let x = -62; x <= 62; x += 0.5) {
    let was = 0;
    for (let z = -600; z > -2700; z -= step) {
      const y = riseAt(x, z);
      worst = Math.max(worst, y - was); high = Math.max(high, y); was = y;
      if (x === 0) straight = Math.max(straight, y);
    }
  }
  ok('nothing you run over is a step your feet cannot take', worst < 0.2, `${(worst * 100).toFixed(1)} cm in one tick at the most, ${high.toFixed(2)} m high`);
  ok('and straight ahead there is a way through that is flat', straight < 0.02, `${straight.toFixed(3)} m`);
  ok('low enough to hop over as well', WALL_H < 1.2 && RAIL_H < 0.4);
  ok('openings every fourteen metres, wide enough for him too', OPENINGS <= 15 && OPEN_HALF * 2 > 3 && GATE_HALF * 2 > 4 && GATES % OPENINGS === 0);
  const w = {};
  let early = 0;
  for (let z = 0; z > -600; z -= 1) for (let x = -60; x <= 60; x += 6) if (wayOn(x, z, road) || riseAt(x, z) > 0) early++;
  ok('there is nothing of a town before the falls', early === 0);
  ok('and none of it in a level', levels.every((env) => !wayOn(0, -800, env)));
  // A car needs its space: the two rows of them lie clear of the front and of the park.
  ok('the cars stand in the street and not on the promenade', CAR_ROWS[0] - 8 > FRONT && CAR_ROWS[1] + 8 < PARK_AT, `${CAR_ROWS.join(' and ')} m in, the front is ${FRONT} deep and the park begins at ${PARK_AT}`);
  let under = 0;
  const spot = { x: 0, z: 0, yaw: 0, paint: 0 };
  for (let n = 1; n < 9; n++) for (const row of [0, 1]) for (let k = -3; k <= 3; k++) { carSpot(n, row, k, spot); wayAt(spot.x, spot.z, w); if (Math.abs(spot.x) < 30 && w.town < FRONT) under++; }
  ok('and none of those you can see from the road is where the sea comes round', under === 0);
}

console.log('\nWHAT MAY STAND WHERE');
{
  const bad = { house: 0, tree: 0, sand: 0, mixed: 0, far: 0 };
  const count = [0, 0, 0, 0];
  const w = {}; const m = { a: 0, b: 0, w: 0 };
  for (let z = -640; z > -2700; z -= 1.5) for (let x = -90; x <= 90; x += 6) {
    const p = placeAt(x, z); wayAt(x, z, w); count[p]++;
    for (let q = 0; q < 4; q++) if (q !== p) for (const k of ['tree', 'rock', 'bush', 'fallen', 'dune', 'pylon']) if (roomFor(q, k, x, z, 1) > 0) bad.mixed++;
    const house = roomFor(CITY, 'pylon', x, z, 3) > 0;
    if (house && (w.town < FRONT + 6 || w.park > -5 || wetAt(x, z, road) > 0)) bad.house++;
    if (wetAt(x, z, road) > 0 && (roomFor(p, 'tree', x, z, 2) > 0) && !shoreNear(x, z, 2, road)) bad.tree++;
    if (p === BEACH && roomFor(p, 'tree', x, z, 2) > 0 && beachIndex(z) % 3) bad.sand++;
    if (p === FOREST && w.park < 66 && Math.abs(x - pathX(x, w.park)) < 3 && ['tree', 'rock', 'fallen'].some((k) => roomFor(p, k, x, z, 1) > 0)) bad.path = (bad.path || 0) + 1;
    // Away from the borders it is the map everybody else has.
    const old = biomeAt(x, z, m);
    if (old !== p && Math.abs(w.on) > 2 && Math.abs(w.on - 192) > 2 && Math.abs(w.on + 96) > 2 && !(w.on > PARK_AT - 1 && w.on < 98) && w.town === w.on) bad.far++;
    layMix(x, z, road, m);
    const lies = m.w > 0.5 ? m.b : m.a;
    if (lies !== p && !(p === FOREST && lies === CITY && Math.abs(x - pathX(x, w.park)) < pathHalf(w.park)) && w.on > -18 && w.on < 140 && Math.abs(w.town) > 0.5) bad.mixed++;
  }
  ok('no house among trees, none on the sand and none on the promenade', bad.house === 0);
  ok('no tree in the sea', bad.tree === 0);
  ok('nothing stands on the path through the park, nor where it ends', !bad.path);
  ok('no fir in the sand of a sea', bad.sand === 0);
  ok('the things of two places never stand mixed up', bad.mixed === 0);
  ok('all four places are as long as they were', bad.far === 0, count.map((c) => Math.round((100 * c) / count.reduce((a, b) => a + b))).join('/') + ' %');
  const thin = (on) => roomFor(FOREST, 'tree', GATES / 2, bandWarp(GATES / 2) - 40 - 288 - 384 * 2 - on, 2);   // between two paths
  ok('the wood gets thin before the first rocks', thin(140) > 0.95 && thin(186) < 0.35 && thin(92) < 0.1, `${[92, 110, 125, 140, 155, 170, 186].map((v) => thin(v).toFixed(2)).join(' ')}`);
}

console.log('\nTHE HORIZON');
{
  const sky = newSky();
  // Once the sky has turned it must be that of the country you are coming to, and at a border it must not be a third one.
  let wrong = 0; let two = 0; let long = 0; let run = 0; let clear = 99; let own = 99;
  for (let z = -640; z > -2700; z -= 1) {
    skyOver(road, 0, z, sky);
    const w = wayAt(0, z, {});
    const turning = sky.w > 0 && sky.w < 1;
    if (turning && !run && own < 99) clear = Math.min(clear, own);
    own = turning ? 0 : own + 1;
    run = turning ? run + 1 : 0; long = Math.max(long, run);
    if (turning && Math.abs(sky.bandB - sky.bandA) !== 1) two++;
    const shown = sky.w > 0.5 ? sky.biomeB : sky.biomeA;
    const here = placeAt(0, z);
    if (!turning && shown !== here && !(here !== CITY && Math.min(Math.abs(w.on + 96), Math.abs(w.on - 84), Math.abs(w.on - 192), Math.abs(w.on - 288)) < 45) && !(here === CITY && w.on < 60)) wrong++;
  }
  ok('it is that of the place you are in or of the one you are coming to', wrong === 0);
  ok('it changes from one to the next and never leaves one out', two === 0);
  ok('each has the sky to itself for a while, and no change drags on', long <= 68 && clear >= 5, `${long} m is the longest change, ${clear} m the shortest clear sky`);
}
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nALL PASS');
process.exit(fails.length ? 1 : 0);
