/**
 * The weather of the road, checked in plain node - no browser, no GPU, no game.
 *
 *   node tools/seasons-node.mjs [--table]
 *
 * core/seasons.js is numbers out of a distance. So the whole road can be walked a
 * quarter of a metre at a time in a second, and the promises it makes held against
 * it: a fine first round, no dusk next to noon, a frozen lake where there should be
 * one, and NOTHING that jumps - not in its own numbers, and not in the light, the
 * haze, the film and the sky that engine/look.js and grade.js make of them.
 */
import fs from 'node:fs';
import {
  BIOME_LEAD, BIOME_BAND, BIOME_COUNT, biomeAt, lakeCentreZ, lakeCentreX, LAKE_HALF_Z, waterAt, lakeIndex, bandWarp,
} from '../src/world/biome.js';
import {
  HOURS, WEATHERS, YEAR, newSky, skyOver, snowLies, wetLies, roadAt, knots, lakeFrozen, iceAt, startFrom,
} from '../src/core/seasons.js';
import { createLook } from '../src/engine/look.js';
import { createGrade } from '../src/engine/grade.js';
import { LYING } from '../src/engine/field.js';

const fails = [];
const ok = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? ' -- ' + detail : ''}`);
  if (!cond) fails.push(label);
};
const ROAD = { weather: 'seasons', time: 'day' };
const CITY_1 = BIOME_LEAD + 8 * BIOME_BAND;     // where the first city after the falls ends
const PLACES = ['forest', 'mountain', 'beach', 'city'];
const at = (d, x = 0) => skyOver(ROAD, x, bandWarp(x) - d, newSky());
const mid = (i) => BIOME_LEAD + (i + 0.5) * BIOME_BAND;

if (process.argv.includes('--table')) {
  for (let i = 7; i < 8 + YEAR + 4; i++) {
    const s = at(mid(i));
    console.log(String(i).padStart(3), PLACES[i % 4].padEnd(9), String(-mid(i)).padStart(6), `rain ${s.rain.toFixed(2)} flakes ${s.flakes.toFixed(2)} fog ${s.air[3].toFixed(2)} wet ${s.wet.toFixed(2)} cover ${s.cover.toFixed(2)} wind ${s.wind.toFixed(2)}`,
      HOURS.map((h, k) => (s.hour[k] > 0.01 ? `${h} ${s.hour[k].toFixed(2)}` : '')).filter(Boolean).join(' '), s.skyA || 'own');
  }
}

/* ------------------------------------------------------------ what it promises */
console.log('\nthe plan');
{
  let bad = '';
  for (let d = -200; d < CITY_1 && !bad; d += 0.5) {
    for (const x of [-60, 0, 60]) {
      const s = at(d, x);
      if (s.rain || s.flakes || s.wet || s.cover || s.hour[0] !== 1 || s.air[0] !== 1 || s.wind !== 1 || s.skyA || s.skyB) bad = `at ${d} m`;
    }
  }
  ok(`round one, the falls and the first city after them are a fine day (to ${CITY_1} m)`, !bad, bad);
}
{
  const s = newSky();
  const same = [];
  for (const time of ['day', 'dusk', 'night']) for (const weather of WEATHERS) {
    for (const z of [0, -904, -1288, -1432, -3000]) {
      skyOver({ time, weather }, 12, z, s);
      const good = s.hour[HOURS.indexOf(time)] === 1 && s.air[WEATHERS.indexOf(weather)] === 1
        && s.hour.reduce((a, b) => a + b) === 1 && s.air.reduce((a, b) => a + b) === 1 && s.wind === 1 && !s.road
        && s.cover === (weather === 'snow' ? 1 : 0) && s.wet === (weather === 'rain' ? 1 : weather === 'fog' ? 0.25 : 0);
      if (!good) same.push(`${time}/${weather}@${z}`);
    }
  }
  ok('a level gets its one hour and its one weather, whole, wherever it lies', !same.length, same.join(' '));
}
{
  // The bands run from 904 and from 1288 m: what they are like is said of their middles.
  const first = at(mid(9)), deep = at(mid(13)), lake = at(1432);
  ok('the first snow falls on the mountain behind the first city', first.flakes > 0.4 && first.cover > 0.4 && first.cover < 0.6 && biomeAt(0, -904) === 1 && at(880).flakes > 0.05 && at(840).flakes === 0, `flakes ${first.flakes.toFixed(2)}, lying ${first.cover.toFixed(2)} in the middle of it`);
  ok('rain on the beach behind it', at(mid(10)).rain > 0.85 && biomeAt(0, -mid(10)) === 2);
  ok('wet and misty in the city behind that', at(mid(11)).air[3] > 0.35 && at(mid(11)).wet > 0.8 && biomeAt(0, -mid(11)) === 3);
  ok('the next mountain is deep in snow', deep.cover > 0.99 && deep.flakes > 0.85 && biomeAt(0, -mid(13)) === 1);
  ok('clear and cold over the frozen lake, all white', lake.cover > 0.97 && lake.air[0] > 0.8 && lake.hour[0] > 0.6);
  let thaw = 0;
  for (let d = 1432; d < 2400 && !thaw; d++) if (snowLies(d) < 0.02) thaw = d;
  ok('and then it thaws', thaw > 1700 && thaw < 2000, `no snow left from ${thaw} m`);
  const seen = HOURS.map((_, k) => { let most = 0; for (let d = 0; d < 808 + YEAR * 96; d += 4) most = Math.max(most, at(d).hour[k]); return most; });
  ok('a year has all four hours in it, each to the full', seen.every((v) => v > 0.95), seen.map((v) => v.toFixed(2)).join(' '));
}
{
  let bad = '', last = null, back = '';
  for (let d = 0; d < 9000; d += 0.5) {
    const h = at(d).hour;
    if (h[0] > 0 && h[2] > 0) bad = `noon and night at ${d} m`;
    if (h[1] > 0 && h[3] > 0) bad = `dusk and dawn at ${d} m`;
    const c = h[0] > 0 && h[3] > 0 ? 3 + h[0] : h[1] + 2 * h[2] + 3 * h[3];       // the clock again, 0..4
    if (last !== null && c < last - 1e-9 && !(last > 3.9 && c < 0.1)) back = `${last.toFixed(3)} -> ${c.toFixed(3)} at ${d} m`;
    last = c;
  }
  ok('the clock only goes forward: dusk is never followed by noon', !bad && !back, bad || back);
}
{
  const bad = [];
  for (let n = 0; n < 9; n++) {
    const z = lakeCentreZ(n), x = lakeCentreX(n), want = n % 2 === 1;
    if (lakeFrozen(n, ROAD) !== want) bad.push(`lake ${n}`);
    if ((iceAt(x, z, ROAD) > 0.99) !== want) bad.push(`ice on ${n}`);
    if (iceAt(x, z, { weather: 'snow', time: 'day' }) !== 0) bad.push(`ice in a level on ${n}`);
    for (const e of [-1, 1]) {
      const s = at(roadAt(x, z + e * LAKE_HALF_Z), x);
      if (want && !(s.cover > 0.75 && snowLies(roadAt(x, z + e * LAKE_HALF_Z)) > 0.75)) bad.push(`no winter at lake ${n}`);
      if (!want && s.cover > 0.001) bad.push(`snow on the open lake ${n}`);
    }
    for (let dx = -130; dx < 130; dx += 9) for (let dz = -60; dz < 60; dz += 5) {
      const a = iceAt(x + dx, z + dz, ROAD);
      if (a !== (want && lakeIndex(z + dz) === n ? waterAt(x + dx, z + dz) : 0)) { bad.push(`shore of ${n}`); dx = 999; break; }
    }
  }
  ok('the first lake never freezes, every second one does, and only on the road', !bad.length, bad.join(', '));
}
{
  const s = { x: 1, z: 1 };
  ok('no word in the address moves nothing', !startFrom('', s) && !startFrom('?q=2', s) && !startFrom('?start=moon', s) && s.x === 1 && s.z === 1);
  startFrom('?q=2&start=snow', s);
  const a = { ...s };
  startFrom('?start=ice', s);
  ok('?start=snow is a little before the first snow mountain', snowLies(roadAt(a.x, a.z)) < 0.25 && -a.z > 808 && -a.z < 904 && at(-a.z).flakes < 0.2, `z ${a.z}`);
  const gap = lakeCentreZ(1) + LAKE_HALF_Z;
  ok('?start=ice is a little before the frozen lake, on dry land', s.z > gap + 15 && s.z < gap + 80 && waterAt(s.x, s.z) === 0 && snowLies(roadAt(s.x, s.z)) > 0.95, `x ${s.x.toFixed(1)}, z ${s.z}`);
}
{
  let differ = 0, same = true;
  const a = newSky(), b = newSky();
  for (let d = CITY_1 + 200; d < CITY_1 + YEAR * 96; d += 24) {
    skyOver(ROAD, 0, -d, a); skyOver(ROAD, 0, -d - YEAR * 96, b);
    if (Math.abs(a.rain - b.rain) > 0.05 || Math.abs(a.air[3] - b.air[3]) > 0.05 || Math.abs(a.flakes - b.flakes) > 0.03) differ++;
    skyOver(ROAD, 0, -d, b);
    if (a.rain !== b.rain || a.cover !== b.cover) same = false;
  }
  ok('no two years alike, and the same place always the same', differ > 20 && same, `${differ} of 87 places differ a year later`);
}

/* -------------------------------------------------------------- what lies there */
console.log('\nwhat lies on the ground');
{
  const twin = (d) => {
    const u = (d - LYING.uLieFrom.value) / BIOME_BAND;
    const S = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
    const k = LYING.uSnowK.value, w = LYING.uWetK.value;
    const j = (v) => v.x + (v.y - v.x) * S(u) + (v.z - v.y) * S(u - 1) + (v.w - v.z) * S(u - 2);
    return [j(k), j(w)];
  };
  let worst = 0, where = 0;
  const sky = newSky();
  for (let d = 0; d < 6000; d += 7) {
    LYING.uLieFrom.value = knots(ROAD, 0, -d, sky, LYING.uSnowK.value, LYING.uWetK.value);
    for (let o = -22; o <= 150; o += 3) {
      const [s, w] = twin(d + o);
      const e = Math.max(Math.abs(s - snowLies(d + o)), Math.abs(w - wetLies(d + o)));
      if (e > worst) { worst = e; where = d + o; }
    }
  }
  ok('four numbers say what lies from 22 m behind you to 150 m ahead, and agree with the plan', worst < 1e-5, `worst ${worst.toExponential(1)} at ${where} m`);
}

/* ------------------------------------------------------------ nothing may jump */
console.log('\nnothing jumps');
const sky = JSON.parse(fs.readFileSync(new URL('../public/assets/sky/sky.json', import.meta.url)));
const look = createLook(sky.skies);
const grade = createGrade();
/** Everything a frame is lit, hazed and printed with, as one list of numbers. */
function frame(env, x, z, names) {
  const L = look.resolve(0, x, z, env);
  const a = grade.resolve(0, x, z, env);
  const o = {};
  const put = (k, v, unit = 1) => { if (names) names.add(k); o[k] = v / unit; };
  put('sun r', L.sun.r * L.sunI, 5); put('sun g', L.sun.g * L.sunI, 5); put('sun b', L.sun.b * L.sunI, 5);
  put('ambient r', L.sh[0].x); put('ambient g', L.sh[0].y); put('ambient b', L.sh[0].z);
  put('haze r', L.haze.r); put('haze g', L.haze.g); put('haze b', L.haze.b);
  put('near', L.near, 60); put('far', L.far, 110); put('night', L.night); put('beams', L.beams); put('cloud', L.cloud);
  put('wind', L.wind, 2); put('reflections', L.envI * (1 - 0.55 * (1 - Math.abs(L.w * 2 - 1)) * (L.w > 0 ? 1 : 0))); put('wet', L.wet); put('snow', L.snow); put('rain', L.rain); put('flakes', L.flakes);
  const u = grade.uniforms;
  for (const k of ['uShade', 'uShine', 'uGamma', 'uGain']) for (const c of 'xyz') put(`${k}.${c}`, u[k].value[c]);
  put('saturation', u.uTone.value.x); put('curve', u.uTone.value.y); put('mist', a.mist, 0.06);
  return o;
}
{
  // Before the weather comes the road is as it was: a border took 32 m, and may.
  const STEP = 0.25;
  const was = { top: 0 }, now = { top: 0 };
  let prev = null, photo = '', pair = null;
  for (let z = -40; z > -7000; z -= STEP) {
    const o = frame(ROAD, 0, z);
    const L = look.out;
    if (prev) {
      const b = -z < CITY_1 - 96 ? was : now;
      for (const k in o) { const v = Math.abs(o[k] - prev[k]) / STEP; if (v > b.top) { b.top = v; b.key = k; b.z = z; } }
    }
    const q = { w: L.w, a: L.skyA, b: L.skyB };
    // How much of the sky each photograph is, now and a step ago.
    const on = (p, s) => (p.a === s ? 1 - p.w : 0) + (p.b === s ? p.w : 0);
    if (pair) for (const s of [pair.a, pair.b, q.a, q.b]) {
      const v = Math.abs(on(pair, s) - on(q, s));
      if (v > STEP * 0.04) photo = `${s} ${on(pair, s).toFixed(3)} -> ${on(q, s).toFixed(3)} at ${z}`;
    }
    pair = q;
    prev = o;
  }
  ok('no number of the light, the haze or the film moves faster than it did at the old borders', now.top < 0.05 && now.top <= was.top, `at most ${(now.top * 100).toFixed(2)}% a metre (${now.key}, ${now.z}); the old borders ${(was.top * 100).toFixed(2)}% (${was.key})`);
  ok('no photograph of the sky comes or goes, it dissolves', !photo, photo);
}
{
  // The same four places a level stands in, against the table look.js had before.
  // (The haze of the city was written down again when its skies were painted over brick rows; nothing else was.)
  const gold = JSON.parse(fs.readFileSync(new URL('./data/levels-light.json', import.meta.url)));
  let worst = 0, where = '';
  for (const g of gold) {
    const o = frame({ weather: g.weather, time: g.time }, g.x, g.z);
    for (const k in g.is) { const e = Math.abs(o[k] - g.is[k]); if (e > worst) { worst = e; where = `${k} in ${g.weather}, ${g.time}, at ${g.z}`; } }
  }
  ok(`a level is lit to the last digit as it was (${gold.length} places)`, worst < 1e-6, `${worst.toExponential(1)} ${worst > 1e-6 ? where : ''}`);
}
{
  const t0 = process.hrtime.bigint(), s = newSky();
  for (let i = 0; i < 200000; i++) skyOver(ROAD, i % 50, -i * 0.03, s);
  const ns = Number(process.hrtime.bigint() - t0) / 200000;
  ok('asking costs next to nothing', ns < 4000, `${ns.toFixed(0)} ns a time`);
}

console.log(`\n${fails.length ? 'FAILED ' + fails.length : 'ALL PASS'}\n`);
process.exit(fails.length ? 1 : 0);
