import * as THREE from 'three';
import { biomeMix, keepCityHidden } from '../world/biome.js';
import { SKY } from './atmosphere.js';
import { HOURS, WEATHERS, newSky, skyOver, knots, roadAt, snowLies, wetLies } from '../core/seasons.js';
import { LYING } from './field.js';
import { coveSide } from '../world/coast.js';

/**
 * engine/look.js
 *
 * WHAT THE LIGHT IS DOING, everywhere, right now.
 *
 * Four things decide it: which biome you are in, the hour, the weather, and how
 * angry the Protector is. Each is a small table; this module multiplies them
 * together and writes the answer into the sky, the fog, the sun and the
 * ambient light, so they can never disagree with each other.
 *
 * The hour and the weather are not words in here but WEIGHTS: this much day and
 * that much dusk, this much clear and that much snow. A level gives all of it to
 * one of each and gets that row of the table, to the last digit. The road through
 * endless (core/seasons.js) glides from one to the next, and since every number
 * of the picture is a sum of the same rows, none of them can jump.
 */

/**
 * Per biome. `pale` is the most sun its snow can take. `amb` scales the ambient light measured from that sky's HDR, `cloud`
 * is how much of the sun a passing cloud takes, `canopy` how much of it a roof of
 * branches does, `wind` how hard the gusts lean.
 */
const BIOME = [
  { sky: 'forest', sun: 0xfff0d6, sunI: 5.8, amb: 1.0, haze: 0.62, near: 16, far: 106, beams: 1.0, cloud: 0.22, wind: 0.75, canopy: 0.90, pale: 1.35 },
  { sky: 'mountain', sun: 0xfff2de, sunI: 5.0, amb: 1.0, haze: 0.34, near: 26, far: 112, beams: 0.35, cloud: 0.42, wind: 1.1 },
  { sky: 'beach', sun: 0xffecc8, sunI: 5.2, amb: 1.0, haze: 0.30, near: 30, far: 112, beams: 0.15, cloud: 0.30, wind: 1.15 },
  { sky: 'city', sun: 0xe9eef6, sunI: 1.7, amb: 1.12, haze: 0.50, near: 20, far: 108, beams: 0.4, cloud: 0.40, wind: 0.6 },
];
/** tint/sat/gamma act on the photograph; the rest on the lights. */
const TIME = {
  day: { tint: [1, 1, 1], sat: 1, gamma: 1, sun: [1, 1, 1], amb: [1, 1, 1], night: 0 },
  dusk: { tint: [0.92, 0.66, 0.55], sat: 0.92, gamma: 1.12, sun: [0.86, 0.46, 0.24], amb: [0.62, 0.50, 0.55], night: 0.12 },
  night: { tint: [0.25, 0.30, 0.42], sat: 0.45, gamma: 1.18, sun: [0.34, 0.42, 0.58], amb: [0.30, 0.35, 0.46], night: 1 },
  // Not dusk run backwards: the air is clean, so it is rose and blue instead of embers.
  dawn: { tint: [0.95, 0.77, 0.73], sat: 0.86, gamma: 1.08, sun: [0.92, 0.60, 0.44], amb: [0.66, 0.60, 0.66], night: 0.08 },
};
/** The dusk photograph is already dusk, so it needs far less grading. */
const DUSK_PHOTO = {
  day: { tint: [1, 1, 1], sat: 1, gamma: 1 },
  dusk: { tint: [1, 0.96, 1], sat: 1.05, gamma: 1 },
  night: { tint: [0.34, 0.36, 0.52], sat: 0.8, gamma: 1.25 },
  dawn: { tint: [1.02, 0.97, 0.97], sat: 0.96, gamma: 0.98 },
};
const WEATHER = {
  clear: { tint: 1, sat: 1, sun: 1, amb: 1, far: 1, near: 1, haze: 0, wet: 0, snow: 0, cloud: 1, wind: 1 },
  rain: { tint: 0.70, sat: 0.55, sun: 0.22, amb: 0.84, far: 0.80, near: 0.6, haze: 0.35, wet: 1, snow: 0, cloud: 0, wind: 1.35 },
  snow: { tint: 0.92, sat: 0.45, sun: 0.50, amb: 0.80, far: 0.72, near: 0.5, haze: 0.45, wet: 0, snow: 1, cloud: 0.3, wind: 0.7 },
  fog: { tint: 0.94, sat: 0.55, sun: 0.35, amb: 0.95, far: 0.66, near: 0.2, haze: 0.9, wet: 0.25, snow: 0, cloud: 0, wind: 0.3 },
};
/**
 * On the road a winter's day is a little brighter than in a level: it is only ever
 * the middle of a glide, and has to hold its own between two fine days.
 */
const ROAD = {
  snow: { tint: 1.0, sat: 0.66, sun: 0.62, amb: 0.92, far: 0.80, haze: 0.38 },
  fog: { sat: 0.68, amb: 1.0 },
  rain: { sat: 0.64 },
};
/** And the storm clouds of 'grey' are a storm already: graded like a blue sky they would be a wall. */
const GREY_PHOTO = {
  clear: { tint: 1, sat: 1 }, rain: { tint: 0.80, sat: 1.0 }, snow: { tint: 1.0, sat: 0.8 }, fog: { tint: 1.0, sat: 0.7 },
};
/** The tables in the order of the weights, for walking along. */
const T4 = HOURS.map((k) => TIME[k]);
const W4L = WEATHERS.map((k) => WEATHER[k]);
const W4R = WEATHERS.map((k) => ({ ...WEATHER[k], ...ROAD[k] }));
let W4 = W4L;
const DUSK4 = HOURS.map((k) => DUSK_PHOTO[k]);
const GREY4 = WEATHERS.map((k) => GREY_PHOTO[k]);
/** Four rows weighed together: one number of each, or one of three. */
const sum = (rows, w, key) => rows[0][key] * w[0] + rows[1][key] * w[1] + rows[2][key] * w[2] + rows[3][key] * w[3];
const sum3 = (rows, w, key, i) => rows[0][key][i] * w[0] + rows[1][key][i] * w[1] + rows[2][key][i] * w[2] + rows[3][key][i] * w[3];

/** At full dread the world is lit like the inside of an ember. */
const DREAD = { tint: [0.52, 0.27, 0.25], sat: 0.62, gamma: 1.32, sun: [0.46, 0.17, 0.10], amb: [0.58, 0.36, 0.36], far: 0.70, near: 0.42 };

/** Windows and street lamps: mostly on by dusk, all of them by night, and never switched at one blow. */
export const lampsAt = (night) => (night < 0.12 ? night * 5 : Math.min(1, 0.6 + (night - 0.12) / 2.2));

/**
 * -1 where the sea lies to the left of the road: see world/coast.js. And 2 at the first lake, where there is
 * open water right across: no headland then, or a piece of it stands over the clouds at the falls.
 */
const seaSide = (band) => (band === 2 ? 2 : band % 4 === 2 && coveSide((band - 2) / 4) < 0 ? -1 : 1);

const SKY_LOOKAHEAD = 12;
const mix = (a, b, t) => a + (b - a) * t;
const _m = { a: 0, b: 0, w: 0 };
const _v = [0, 0, 0];
const _t = [0, 0, 0];

/** Ambient strength every sky is normalised to, as average radiance. */
const AMBIENT = 0.40;

export function createLook(skies) {
  const norm = {};
  for (const [k, s] of Object.entries(skies)) {
    const c = s.sh[0];
    norm[k] = AMBIENT / Math.max(0.05, 0.282095 * (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]));
  }
  /** What the rest of the frame reads. */
  const out = {
    skyA: 'forest', skyB: 'forest', w: 0,
    sun: new THREE.Color(), sunI: 1,
    sh: Array.from({ length: 9 }, () => new THREE.Vector3()),
    near: 20, far: 110, night: 0, stars: 0, beams: 0, wet: 0, snow: 0, rain: 0, flakes: 0, haze: new THREE.Color(), envI: 0.4,
    cloud: 0, canopy: 0, wind: 1, skyL: new THREE.Vector3(1, 1, 1),
    biome: 0, biomeA: 0, biomeB: 0, w01: 0,      // where you are, for whoever scatters things about
  };
  const _c = new THREE.Color();

  function skyFor(b, H) {
    const n = BIOME[b].sky;
    return n === 'city' && H[1] + H[2] > 0.5 && skies.dusk ? 'dusk' : n;
  }
  const S = newSky();
  /** What the two photographs of the moment are graded by. */
  const photoA = { tint: [1, 1, 1], sat: 1, gamma: 1 };
  const photoB = { tint: [1, 1, 1], sat: 1, gamma: 1 };
  function photo(out_, sky) {
    const t = sky === 'dusk' ? DUSK4 : T4;
    const w = sky === 'grey' ? GREY4 : W4;
    const k = sum(w, S.air, 'tint');
    // The wood's picture is a bright warm mist. With snow under it that is a cold one.
    const cold = S.road && sky === 'forest' ? S.cover : 0;
    for (let i = 0; i < 3; i++) out_.tint[i] = sum3(t, S.hour, 'tint', i) * k * (1 - cold * (0.21 - 0.05 * i));
    out_.sat = sum(t, S.hour, 'sat') * sum(w, S.air, 'sat');
    out_.gamma = sum(t, S.hour, 'gamma');
  }

  /**
   * @param {number} dread 0..1
   * @param {{time:string, weather:string}} env
   */
  function resolve(dread, x, z, env) {
    skyOver(env, x, z - SKY_LOOKAHEAD, S);
    W4 = S.road ? W4R : W4L;
    const H = S.hour;
    const air = S.air;
    const Wt = (key) => sum(W4, air, key);
    keepCityHidden(x, z, biomeMix(x, z - SKY_LOOKAHEAD, _m));
    let w = Number.isFinite(_m.w) ? _m.w : 0;
    out.biomeA = _m.a;
    out.biomeB = _m.b;
    out.w01 = w;
    out.biome = w > 0.5 ? _m.b : _m.a;
    // On the road the light goes with the horizon, which is ahead of the ground: TURN in core/seasons.js.
    const ga = _m.a, gb = _m.b, gw = w;
    if (S.slow) { _m.a = S.biomeA; _m.b = S.biomeB; w = S.w; }
    // The waterfall has a sky of its own: mountains over the rim, and turned
    // round, because that shot is the only one that looks back the way you came.
    const gorge = !!(env && env.scene === 'falls');
    if (gorge) { _m.a = _m.b = out.biomeA = out.biomeB = out.biome = 1; w = out.w01 = 0; S.skyA = S.skyB = ''; }
    SKY.skyTurn.value = gorge ? -1 : 1;
    out.gorge = gorge;
    const A = BIOME[_m.a];
    const B = BIOME[_m.b];
    const sa = S.skyA && skies[S.skyA] ? S.skyA : S.road ? BIOME[_m.a].sky : skyFor(_m.a, H);
    const sb = S.skyB && skies[S.skyB] ? S.skyB : S.road ? BIOME[_m.b].sky : skyFor(_m.b, H);
    photo(photoA, sa);
    photo(photoB, sb);
    const pa = photoA;
    const pb = photoB;
    // Colour turns before brightness does: a sky that only dims looks like a
    // cloud, one that reddens first looks like something is wrong.
    const dt = Math.pow(dread, 0.75);

    out.skyA = sa;
    out.skyB = sb;
    out.w = sa === sb ? 0 : w;

    const tint = SKY.skyTint.value;
    for (let i = 0; i < 3; i++) _v[i] = mix(pa.tint[i], pb.tint[i], w) * mix(1, DREAD.tint[i], dt);
    tint.set(_v[0], _v[1], _v[2]);
    SKY.skySat.value = mix(pa.sat, pb.sat, w) * mix(1, DREAD.sat, dt);
    SKY.skyGamma.value = mix(pa.gamma, pb.gamma, w) * mix(1, DREAD.gamma, dt);
    SKY.skyMix.value = out.w;
    // The bay in the picture opens to the right. Where the sea is on your left it is seen from its other side.
    SKY.skyFlip.value.set(S.road && !gorge ? seaSide(S.bandA) : 1, S.road && !gorge ? seaSide(S.bandB) : 1);

    const ha = skies[sa].horizon;
    const hb = skies[sb].horizon;
    const hz = Math.min(1, mix(A.haze, B.haze, w) + Wt('haze'));
    // Haze is the horizon's own colour lifted toward white, never a new one.
    const lift = 0.34 + 0.2 * Wt('haze');
    const h = SKY.skyHaze.value;
    h.x = mix(mix(ha[0], hb[0], w) / 255, 0.86, lift);
    h.y = mix(mix(ha[1], hb[1], w) / 255, 0.88, lift);
    h.z = mix(mix(ha[2], hb[2], w) / 255, 0.90, lift);
    h.w = hz;
    // The same colour, graded on the CPU, for anything that wants a flat one.
    const l = h.x * 0.299 + h.y * 0.587 + h.z * 0.114;
    const g = SKY.skyGamma.value;
    const s = SKY.skySat.value;
    out.haze.setRGB(
      Math.pow(Math.max(0, mix(l, h.x, s)), g) * tint.x,
      Math.pow(Math.max(0, mix(l, h.y, s)), g) * tint.y,
      Math.pow(Math.max(0, mix(l, h.z, s)), g) * tint.z,
      THREE.SRGBColorSpace,
    );

    out.near = mix(A.near, B.near, w) * Wt('near') * mix(1, DREAD.near, dread);
    out.far = mix(A.far, B.far, w) * Wt('far') * mix(1, DREAD.far, dread);
    // Below about 62 m the Protector arrives faster than you can read what is
    // in front of you. Weather and dread stack, so the floor is on the product.
    out.far = Math.max(out.far, 62);
    out.near = Math.min(out.near, out.far * 0.45);
    if (gorge) { out.near = 30; out.far = 210; }

    out.sun.setHex(A.sun).lerp(_c.setHex(B.sun), w);
    out.sun.r *= sum3(T4, H, 'sun', 0) * mix(1, DREAD.sun[0], dread);
    out.sun.g *= sum3(T4, H, 'sun', 1) * mix(1, DREAD.sun[1], dread);
    out.sun.b *= sum3(T4, H, 'sun', 2) * mix(1, DREAD.sun[2], dread);
    const sunny = Wt('sun');
    const dim = Wt('amb');
    out.sunI = mix(A.sunI, B.sunI, w) * sunny;
    // Snow sends nearly all of it back, and the eye closes a little. (No level has sun on snow.)
    if (S.road && S.cover > 0) {
      const c = Math.min(1, S.cover * 1.25);
      out.sunI = mix(out.sunI, Math.min(out.sunI, mix(A.pale || 2.5, B.pale || 2.5, w)), c) * (1 - 0.3 * c * H[1]);
      out.sun.r *= 1 - 0.07 * c;
      out.sun.b *= 1 + 0.08 * c;
    }
    // Between dusk and dark the sky is the first to go. The ground must not stay behind.
    if (S.road) out.sunI *= 1 - 1.7 * H[1] * H[2];

    // A wood is lit from straight above, where the gap is, and snow looks straight up.
    const bowl = S.road ? 1 - 0.18 * Math.min(1, S.cover * 1.25) * ((sa === 'forest' ? 1 - w : 0) + (sb === 'forest' ? w : 0)) : 1;
    const ka = norm[sa] * mix(A.amb, B.amb, w) * dim * (1 - w) * bowl;
    const kb = norm[sb] * mix(A.amb, B.amb, w) * dim * w * bowl;
    const da = skies[sa].sh;
    const db = skies[sb].sh;
    for (let i = 0; i < 3; i++) _t[i] = sum3(T4, H, 'amb', i) * mix(1, DREAD.amb[i], dread);
    // The evening sky over the city is a deep blue. By night, and on snow, that is paint
    // and not light.
    const plain = S.road ? Math.min(0.5, 0.42 * H[2] + 0.5 * H[1] * S.cover) : 0;
    for (let n = 0; n < 9; n++) {
      const v = out.sh[n];
      for (let i = 0; i < 3; i++) {
        _v[i] = (da[n][i] * ka + db[n][i] * kb) * _t[i];
      }
      if (plain > 0) {
        const y = 0.3 * _v[0] + 0.5 * _v[1] + 0.2 * _v[2];
        for (let i = 0; i < 3; i++) _v[i] = mix(_v[i], y, plain);
      }
      v.set(_v[0], _v[1], _v[2]);
    }
    out.night = sum(T4, H, 'night');
    // Stars want a clear night. In a level they have always been there, and stay.
    out.stars = S.road ? out.night * air[0] : out.night;
    // How much of the air you can see lit. Rain and cloud take the beams away.
    out.beams = gorge ? 0 : mix(A.beams || 0, B.beams || 0, w) * sunny * (1 - 0.6 * out.night) * mix(1, 0.7, dread);
    // White ground already sends the light back up; lit air on top of it is only glare.
    if (S.road) out.beams *= 1 - 0.7 * Math.min(1, S.cover * 1.25);
    // What lies on the ground where you are, and what is coming down.
    LYING.uLieFrom.value = knots(env, x, z, S, LYING.uSnowK.value, LYING.uWetK.value);
    out.wet = S.road ? wetLies(roadAt(x, z)) : S.wet;
    out.snow = S.road ? snowLies(roadAt(x, z)) : S.cover;
    out.road = S.road;
    out.rain = S.rain;
    out.flakes = S.flakes;
    out.envI = 0.42 * dim * sum3(T4, H, 'amb', 1) * mix(1, 0.55, dread);
    // What is left of the sky as something to be mirrored: the same factors the
    // ambient light has just had, so a wet stone and its shaded side agree - but
    // dimmed by the weather as far as the sky you SEE is. The ambient light is
    // kept up in the rain so you can find your way; a wet road that mirrors a
    // brighter sky than the one over it looks dusty instead of wet.
    const ref = mix(A.amb, B.amb, w) * Math.pow(Wt('tint'), 2.2);
    out.skyL.set(ref * _t[0], ref * _t[1], ref * _t[2]);
    out.cloud = gorge ? 0 : mix(A.cloud, B.cloud, w) * Wt('cloud') * (1 - 0.7 * out.night);
    // Shade of leaves falls where the leaves are, whatever the sky is doing.
    out.canopy = gorge ? 0 : mix(BIOME[ga].canopy || 0, BIOME[gb].canopy || 0, gw) * (1 - 0.5 * Wt('wet')) * (1 - 0.4 * out.night);
    out.wind = mix(A.wind, B.wind, w) * Wt('wind') * S.wind;
    return out;
  }
  return { out, resolve };
}
