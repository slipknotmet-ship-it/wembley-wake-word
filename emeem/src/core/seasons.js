/**
 * core/seasons.js - THE WEATHER OF THE ROAD.
 *
 * Endless used to be one clear noon from the first step to the last. Now every
 * place has weather of its own, and the day goes by as you run: a light snow on
 * the first mountain past the falls, a storm on the beach behind it, rain in the
 * city, then the big winter with the lake frozen over, a thaw, dusk, a wet night,
 * a morning, and a summer's lake to paddle across.
 *
 * NUMBERS OUT OF THE DISTANCE, AND NOTHING ELSE. No clock, no dice, no state: the
 * same place has the same weather for everybody, every time, so that one day
 * several people can share one world. Nothing in here knows what a picture is.
 * engine/look.js turns these numbers into light, grade.js into film, the ground
 * and the props ask how much snow lies where (see engine/field.js).
 *
 * TWO KINDS OF THING. What FALLS, and the light it falls through, is the same all
 * round you, so it follows where you are. What LIES - snow, wet ground - belongs
 * to the place it lies in, whoever is looking: you see the snow line before you
 * reach it, and no white ever grows under your feet.
 *
 * NOTHING JUMPS. A row of the table below is the middle of one band of country
 * (96 m, see biome.js), and everything glides from one middle to the next on an
 * S-curve: a hundred metres of running from the first flake to the thick of it.
 *
 * A campaign level names one weather and one hour, and gets exactly those. It is
 * the word 'seasons' in state.env.weather that hands the sky over to this file.
 */
import {
  BIOME_LEAD, BIOME_BAND, BIOME_COUNT, BEACH, CITY, biomeMix,
  lakeIndex, lakeCentreX, lakeCentreZ, LAKE_HALF_Z, waterAt, bandWarp,
} from '../world/biome.js';

/** In the order of the weights below. */
export const HOURS = ['day', 'dusk', 'night', 'dawn'];
export const WEATHERS = ['clear', 'rain', 'snow', 'fog'];
/** What state.env.weather says when the sky follows the road. */
export const SEASONS = 'seasons';

/** The last band that is simply a fine day: the first city you wake up near, and the wood behind it. */
const FINE = 8;
/** Bands in a year: six rounds of four places, which is also two lakes. */
export const YEAR = 24;

/**
 * ONE YEAR, band by band from the end of FINE.
 *
 *   rain snow fog   how much of each is in the air; what is missing to 1 is clear
 *   wet cover       water and snow that LIE there, 0 none to 1 all of it
 *   wind            times what the place has anyway
 *   hour            0 noon, 1 dusk, 2 night, 3 dawn, and 4 is noon again
 *   sky             a photograph to stand in for the place's own
 */
const ROWS = [
  //                rain  snow  fog   wet   cover wind  hour
  /*  8 forest   */ [0.00, 0.00, 0.00, 0.00, 0.00, 1.00, 0.00],
  /*  9 mountain */ [0.00, 0.55, 0.00, 0.00, 0.50, 1.00, 0.00],   // the first snow, and not much of it
  /* 10 beach    */ [0.95, 0.00, 0.00, 1.00, 0.00, 1.60, 0.00, 'grey'],   // the storm
  /* 11 city     */ [0.30, 0.00, 0.45, 0.90, 0.00, 0.80, 0.00],   // what is left of it, and mist
  /* 12 forest   */ [0.00, 0.62, 0.12, 0.15, 0.70, 0.80, 0.00],   // it has turned cold
  /* 13 mountain */ [0.00, 0.92, 0.00, 0.00, 1.00, 1.30, 0.00],   // the thick of winter
  /* 14 lake     */ [0.00, 0.08, 0.00, 0.00, 1.00, 1.00, 0.08, 'mountain'],   // clear, cold, and frozen
  /* 15 city     */ [0.00, 0.42, 0.00, 0.10, 0.90, 0.60, 1.15],   // lamps come on over the snow
  /* 16 forest   */ [0.00, 0.00, 0.42, 0.45, 0.34, 0.60, 1.20],   // the thaw
  /* 17 mountain */ [0.00, 0.00, 0.00, 0.10, 0.22, 1.00, 1.40],
  /* 18 beach    */ [0.00, 0.00, 0.00, 0.00, 0.00, 1.00, 1.65],
  /* 19 city     */ [0.75, 0.00, 0.00, 1.00, 0.00, 0.90, 2.00],   // a wet night, and lamps in the puddles
  /* 20 forest   */ [0.00, 0.00, 0.45, 0.35, 0.00, 0.60, 2.00],
  /* 21 mountain */ [0.00, 0.00, 0.00, 0.00, 0.00, 1.00, 2.20],   // stars
  /* 22 beach    */ [0.00, 0.00, 0.10, 0.00, 0.00, 0.80, 3.00],   // the sun comes up
  /* 23 city     */ [0.00, 0.00, 0.45, 0.20, 0.00, 0.50, 3.70],
  /* 24 forest   */ [0.00, 0.00, 0.00, 0.00, 0.00, 1.00, 4.00],   // spring
  /* 25 mountain */ [0.00, 0.00, 0.00, 0.00, 0.00, 1.20, 4.00],
  /* 26 lake     */ [0.00, 0.00, 0.00, 0.00, 0.00, 1.00, 4.00],   // open water, and the canoes
  /* 27 city     */ [0.50, 0.00, 0.00, 0.80, 0.00, 1.00, 4.00],   // a shower
  /* 28 forest   */ [0.00, 0.00, 0.30, 0.25, 0.00, 0.70, 4.00],
  /* 29 mountain */ [0.00, 0.00, 0.00, 0.00, 0.00, 1.40, 4.00],
  /* 30 beach    */ [0.00, 0.00, 0.00, 0.00, 0.00, 1.20, 4.00],
  /* 31 city     */ [0.00, 0.00, 0.28, 0.10, 0.00, 0.70, 4.00],
];
/** Bands that may borrow each other's weather from the second year on: never a lake, never the winter. */
const SWAP = { [CITY]: [11, 19, 23, 27, 31], [BEACH]: [10, 18, 22, 30] };

const hash = (a, b) => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const ease = (t) => t * t * (3 - 2 * t);

/* --------------------------------------------------------------- the bands */

const N = 7;
const row = () => ({ v: new Float64Array(N), sky: '' });
/** The last few rows worked out: the same two are asked for all day long. */
const memo = new Map();

/** What the middle of band i is like. Bands count from 0, the first wood. */
function bandRow(i) {
  let r = memo.get(i);
  if (r) return r;
  if (memo.size > 64) memo.clear();
  r = row();
  if (i <= FINE) { r.v.set(ROWS[0]); memo.set(i, r); return r; }
  const year = Math.floor((i - FINE) / YEAR);
  const at = FINE + ((i - FINE) % YEAR);
  const own = ROWS[at - FINE];
  for (let n = 0; n < N; n++) r.v[n] = own[n];
  if (year > 0) {
    // Never the same year twice. The hour and the winter stay: they are what the
    // road is known by. What the sky does on the days between is dealt out again.
    const deck = SWAP[at % BIOME_COUNT];
    const k = deck ? deck.indexOf(at) : -1;
    if (k >= 0) {
      const from = ROWS[deck[(k + year) % deck.length] - FINE];
      r.v[0] = from[0]; r.v[2] = from[2]; r.v[3] = from[3]; r.v[5] = from[5];
    }
    const much = 0.72 + 0.5 * hash(i, 1);
    r.v[0] = Math.min(0.95, r.v[0] * much);
    r.v[2] = Math.min(0.6, r.v[2] * (0.72 + 0.6 * hash(i, 2)));
    if (own[4] < 0.95) { r.v[1] = Math.min(0.95 - r.v[0], r.v[1] * (0.75 + 0.5 * hash(i, 3))); r.v[4] = Math.min(0.94, r.v[4] * (0.8 + 0.4 * hash(i, 4))); }
    r.v[2] = Math.min(r.v[2], 1 - r.v[0] - r.v[1]);
  }
  const place = i % BIOME_COUNT;
  const dark = r.v[6] > 0.5 && r.v[6] < 3.5;
  // Each band is under one photograph from end to end, which is why two are
  // always enough, whatever the hour and the weather do meanwhile.
  r.sky = own[7] === 'mountain' ? 'mountain'
    : place === BEACH && r.v[0] > 0.5 ? 'grey'
      : place === CITY && dark ? 'dusk' : '';
  memo.set(i, r);
  return r;
}

/** Metres along the road, bent the way the bands are: see bandWarp(). */
export const roadAt = (x, z) => bandWarp(x) - z;
const bandsIn = (d) => (d - BIOME_LEAD) / BIOME_BAND;

/** One number of the table at a distance. 3 wet, 4 snow that lies. */
function lies(d, n) {
  const u = bandsIn(d) - 0.5;
  if (u <= FINE) return 0;
  const i = Math.floor(u);
  const a = bandRow(i).v[n];
  return a + (bandRow(i + 1).v[n] - a) * ease(u - i);
}
/** Snow on the ground at (x, z), 0..1. Only for a road that has seasons: ask skyOver() first. */
export const snowLies = (d) => lies(d, 4);
export const wetLies = (d) => lies(d, 3);

/** The same for anybody: how deep the snow lies at a place, 0..1, on the road or in a level. */
export const coverAt = (env, x, z) => (!env ? 0 : env.weather === SEASONS ? snowLies(roadAt(x, z)) : env.weather === 'snow' ? 1 : 0);

/* ------------------------------------------------------------------ the sky */

/**
 * WHEN THE HORIZON CHANGES. What stands on it has to be what you are coming to, not what is
 * under your feet: trunks as tall as mountains behind the first scree, or a headland with
 * street lamps in front of it, are a picture that somebody forgot to change. So the next
 * country is there by the time you come out of this one, and the change is over the last of
 * the trees, the rocks or the houses, and there is nothing but haze between the two
 * (engine/atmosphere.js). Only the town has to be reached first: a sea front stands under
 * the sky of its beach, and its own sky belongs behind its own house fronts.
 *
 * Metres from the border to the middle of the change, by what begins there, and half of how
 * long it takes: as long as there is room for, or a dark mountain turns into a bright sea
 * before your eyes. (Everybody asks for a place 12 m ahead of you, so it is that much sooner.)
 */
const TURN = [-20, -20, -20, 25];
const TURN_HALF = [22, 33, 33, 23];
/** The border behind the falls: nobody sees what is behind it before he has gone over, see keepCityHidden(). */
const FALLS_EDGE = 3;

export const newSky = () => ({
  /** Weights, each four adding up to one: see HOURS and WEATHERS. */
  hour: new Float64Array([1, 0, 0, 0]),
  air: new Float64Array([1, 0, 0, 0]),
  /** What falls, 0..1. */
  rain: 0, flakes: 0,
  /** What lies where you stand, 0..1. */
  wet: 0, cover: 0,
  wind: 1,
  /** Photographs: of the country behind, of the country ahead, and how far over. '' is the place's own. */
  road: false, skyA: '', skyB: '', w: 0, biomeA: 0, biomeB: 0,
  /** And which two bands those are: the sea has to lie on the same side in both, see coast.js. */
  bandA: 0, bandB: 0,
  /** They change before the ground does, and take longer over it. At the falls, and in a level, they do not. */
  slow: false,
});

/** Levels: how wet and how white each weather leaves the ground. */
const LEVEL_WET = { rain: 1, fog: 0.25 };

/**
 * Everything the sky is at a place. `env` is state.env: one word and one hour for
 * a level, or 'seasons' for the road.
 */
export function skyOver(env, x, z, out) {
  const H = out.hour;
  const A = out.air;
  H[0] = H[1] = H[2] = H[3] = 0;
  A[0] = A[1] = A[2] = A[3] = 0;
  if (!env || env.weather !== SEASONS) {
    const t = env ? HOURS.indexOf(env.time) : 0;
    const w = env ? WEATHERS.indexOf(env.weather) : 0;
    H[t < 0 ? 0 : t] = 1;
    A[w < 0 ? 0 : w] = 1;
    out.rain = A[1]; out.flakes = A[2];
    out.wet = (env && LEVEL_WET[env.weather]) || 0;
    out.cover = A[2];
    out.wind = 1;
    out.road = out.slow = false; out.skyA = out.skyB = ''; out.w = 0; out.bandA = out.bandB = 0;
    return out;
  }
  const u = Math.max(0, bandsIn(roadAt(x, z)) - 0.5);
  const i = Math.floor(u);
  const a = bandRow(i).v;
  const b = bandRow(i + 1).v;
  const t = ease(u - i);
  const at = (n) => a[n] + (b[n] - a[n]) * t;
  out.rain = at(0); out.flakes = at(1);
  const fog = at(2);
  out.wet = at(3); out.cover = at(4); out.wind = at(5);
  A[1] = out.rain; A[2] = out.flakes; A[3] = fog;
  A[0] = Math.max(0, 1 - out.rain - out.flakes - fog);
  // The clock only ever goes forward, so noon follows noon and never dusk.
  let to = b[6];
  while (to < a[6] - 2) to += 4;
  const h = a[6] + (to - a[6]) * t;
  const k = Math.floor(h);
  // An hour somebody has asked for by name is kept: the tools do, to look at one thing twice.
  const named = HOURS.indexOf(env.time);
  if (named > 0) H[named] = 1;
  else { H[k & 3] = 1 - (h - k); H[(k + 1) & 3] += h - k; }

  // The photographs change before the border, all but the town's: see TURN.
  out.road = true;
  const v = bandsIn(roadAt(x, z));
  const n = Math.max(0, Math.floor(v));
  // Of the border behind you and the one ahead, the one whose change you have begun last.
  let band = n;
  let q = 0;
  for (let edge = n; edge <= n + 1; edge++) {
    if (edge < 1) continue;
    const half = TURN_HALF[edge % BIOME_COUNT];
    const s = (v - edge) * BIOME_BAND - TURN[edge % BIOME_COUNT] + half;
    if (s <= 0) { if (edge === n) band = n - 1; break; }
    band = edge;
    q = Math.min(1, s / (2 * half));
  }
  if (Math.abs(v - FALLS_EDGE) < 0.5) {
    biomeMix(x, z, _m);
    out.slow = false;
    out.w = _m.w; out.skyA = out.skyB = '';
    out.biomeA = _m.a; out.biomeB = _m.b; out.bandA = out.bandB = FALLS_EDGE - 1;
    return out;
  }
  out.slow = true;
  const from = q > 0 && q < 1 ? band - 1 : band;
  out.w = q > 0 && q < 1 ? q : 0;              // at one even pace: see skyBankOf() in engine/atmosphere.js
  out.bandA = from; out.bandB = band;
  out.skyA = bandRow(from).sky; out.skyB = bandRow(band).sky;
  out.biomeA = from % BIOME_COUNT; out.biomeB = band % BIOME_COUNT;
  return out;
}
const _m = { a: 0, b: 0, w: 0 };

/* ------------------------------------------------------- what lies, for a picture */

/**
 * Snow and wet ground along the road for the graphics chip: the middles of four
 * bands in a row, which is all the numbers there are. They reach from behind the
 * camera to well past where the haze closes, and when they move on, what they say
 * about any one place stays what it was.
 * @param {{x:number,y:number,z:number,w:number}} cover  filled in
 * @param {{x:number,y:number,z:number,w:number}} wet    filled in
 * @returns {number} how far along the road the first one is
 */
export function knots(env, x, z, sky, cover, wet) {
  if (!env || env.weather !== SEASONS) {
    cover.x = cover.y = cover.z = cover.w = sky.cover;
    wet.x = wet.y = wet.z = wet.w = sky.wet;
    return 0;
  }
  const i = Math.max(0, Math.floor(bandsIn(roadAt(x, z) - 24) - 0.5));
  const a = bandRow(i).v, b = bandRow(i + 1).v, c = bandRow(i + 2).v, d = bandRow(i + 3).v;
  cover.x = a[4]; cover.y = b[4]; cover.z = c[4]; cover.w = d[4];
  wet.x = a[3]; wet.y = b[3]; wet.z = c[3]; wet.w = d[3];
  return BIOME_LEAD + (i + 0.5) * BIOME_BAND;
}

/* ------------------------------------------------------------------ the ice */

/**
 * WHICH LAKES ARE FROZEN. The first one ends in the falls and never is. The next
 * lies in the middle of the big winter, and after that every second one does.
 * In a level there is no ice: they are about canoes.
 */
export const lakeFrozen = (n, env) => n > 0 && n % 2 === 1 && !!env && env.weather === SEASONS;
/** 0 on land and on open water, 1 out on the ice, with the shore's own ramp between: the twin of waterAt(). */
export const iceAt = (x, z, env) => (lakeFrozen(lakeIndex(z), env) ? waterAt(x, z) : 0);

/* --------------------------------------------------------------- the address */

/**
 * For looking at the winter without running a kilometre to it: `?start=snow` is a
 * little before the first snow, `?start=ice` a little before the frozen lake.
 * Written nowhere, and it moves the start of an endless run and nothing else.
 */
export function startFrom(search, spawn) {
  let word = '';
  try { word = new URLSearchParams(search).get('start') || ''; } catch { return false; }
  if (word === 'snow') { spawn.x = 0; spawn.z = -(BIOME_LEAD + FINE * BIOME_BAND + 54); return true; }
  if (word === 'ice') { spawn.x = lakeCentreX(1); spawn.z = lakeCentreZ(1) + LAKE_HALF_Z + 44; return true; }
  return false;
}
