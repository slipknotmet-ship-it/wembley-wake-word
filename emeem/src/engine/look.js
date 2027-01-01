import * as THREE from 'three';
import { biomeMix, keepCityHidden } from '../world/biome.js';
import { SKY } from './atmosphere.js';

/**
 * engine/look.js
 *
 * WHAT THE LIGHT IS DOING, everywhere, right now.
 *
 * Four things decide it: which biome you are in, the hour, the weather, and how
 * angry the Protector is. Each is a small table; this module multiplies them
 * together and writes the answer into the sky, the fog, the sun and the
 * ambient light, so they can never disagree with each other.
 */

/**
 * Per biome. `amb` scales the ambient light measured from that sky's HDR, `cloud`
 * is how much of the sun a passing cloud takes, `canopy` how much of it a roof of
 * branches does, `wind` how hard the gusts lean.
 */
const BIOME = [
  { sky: 'forest', sun: 0xfff0d6, sunI: 5.8, amb: 1.0, haze: 0.62, near: 16, far: 106, beams: 1.0, cloud: 0.22, wind: 0.75, canopy: 0.90 },
  { sky: 'mountain', sun: 0xfff2de, sunI: 5.0, amb: 1.0, haze: 0.34, near: 26, far: 112, beams: 0.35, cloud: 0.42, wind: 1.1 },
  { sky: 'beach', sun: 0xffecc8, sunI: 5.2, amb: 1.0, haze: 0.30, near: 30, far: 112, beams: 0.15, cloud: 0.30, wind: 1.15 },
  { sky: 'city', sun: 0xe9eef6, sunI: 1.7, amb: 1.12, haze: 0.50, near: 20, far: 108, beams: 0.4, cloud: 0.40, wind: 0.6 },
];
/** tint/sat/gamma act on the photograph; the rest on the lights. */
const TIME = {
  day: { tint: [1, 1, 1], sat: 1, gamma: 1, sun: [1, 1, 1], amb: [1, 1, 1], night: 0 },
  dusk: { tint: [0.92, 0.66, 0.55], sat: 0.92, gamma: 1.12, sun: [0.86, 0.46, 0.24], amb: [0.62, 0.50, 0.55], night: 0.12 },
  night: { tint: [0.25, 0.30, 0.42], sat: 0.45, gamma: 1.18, sun: [0.34, 0.42, 0.58], amb: [0.30, 0.35, 0.46], night: 1 },
};
/** The dusk photograph is already dusk, so it needs far less grading. */
const DUSK_PHOTO = {
  dusk: { tint: [1, 0.96, 1], sat: 1.05, gamma: 1 },
  night: { tint: [0.34, 0.36, 0.52], sat: 0.8, gamma: 1.25 },
};
const WEATHER = {
  clear: { tint: 1, sat: 1, sun: 1, amb: 1, far: 1, near: 1, haze: 0, wet: 0, snow: 0, cloud: 1, wind: 1 },
  rain: { tint: 0.70, sat: 0.55, sun: 0.22, amb: 0.84, far: 0.80, near: 0.6, haze: 0.35, wet: 1, snow: 0, cloud: 0, wind: 1.35 },
  snow: { tint: 0.92, sat: 0.45, sun: 0.50, amb: 0.80, far: 0.72, near: 0.5, haze: 0.45, wet: 0, snow: 1, cloud: 0.3, wind: 0.7 },
  fog: { tint: 0.94, sat: 0.55, sun: 0.35, amb: 0.95, far: 0.66, near: 0.2, haze: 0.9, wet: 0.25, snow: 0, cloud: 0, wind: 0.3 },
};
/** At full dread the world is lit like the inside of an ember. */
const DREAD = { tint: [0.52, 0.27, 0.25], sat: 0.62, gamma: 1.32, sun: [0.46, 0.17, 0.10], amb: [0.58, 0.36, 0.36], far: 0.70, near: 0.42 };

const SKY_LOOKAHEAD = 12;
const mix = (a, b, t) => a + (b - a) * t;
const _m = { a: 0, b: 0, w: 0 };
const _v = [0, 0, 0];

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
    near: 20, far: 110, night: 0, beams: 0, wet: 0, snow: 0, haze: new THREE.Color(), envI: 0.4,
    cloud: 0, canopy: 0, wind: 1, skyL: new THREE.Vector3(1, 1, 1),
    biome: 0, biomeA: 0, biomeB: 0, w01: 0,      // where you are, for whoever scatters things about
  };
  const _c = new THREE.Color();

  function skyFor(b, time) {
    const n = BIOME[b].sky;
    return n === 'city' && time !== 'day' && skies.dusk ? 'dusk' : n;
  }
  function photo(sky, time) {
    return sky === 'dusk' && DUSK_PHOTO[time] ? DUSK_PHOTO[time] : TIME[time];
  }

  /**
   * @param {number} dread 0..1
   * @param {{time:string, weather:string}} env
   */
  function resolve(dread, x, z, env) {
    const time = env && TIME[env.time] ? env.time : 'day';
    const T = TIME[time];
    const W = (env && WEATHER[env.weather]) || WEATHER.clear;
    keepCityHidden(x, z, biomeMix(x, z - SKY_LOOKAHEAD, _m));
    let w = Number.isFinite(_m.w) ? _m.w : 0;
    // The waterfall has a sky of its own: mountains over the rim, and turned
    // round, because that shot is the only one that looks back the way you came.
    const gorge = !!(env && env.scene === 'falls');
    if (gorge) { _m.a = 1; _m.b = 1; w = 0; }
    SKY.skyTurn.value = gorge ? -1 : 1;
    out.gorge = gorge;
    const A = BIOME[_m.a];
    const B = BIOME[_m.b];
    const sa = skyFor(_m.a, time);
    const sb = skyFor(_m.b, time);
    const pa = photo(sa, time);
    const pb = photo(sb, time);
    // Colour turns before brightness does: a sky that only dims looks like a
    // cloud, one that reddens first looks like something is wrong.
    const dt = Math.pow(dread, 0.75);

    out.skyA = sa;
    out.skyB = sb;
    out.w = sa === sb ? 0 : w;

    const tint = SKY.skyTint.value;
    for (let i = 0; i < 3; i++) _v[i] = mix(pa.tint[i], pb.tint[i], w) * W.tint * mix(1, DREAD.tint[i], dt);
    tint.set(_v[0], _v[1], _v[2]);
    SKY.skySat.value = mix(pa.sat, pb.sat, w) * W.sat * mix(1, DREAD.sat, dt);
    SKY.skyGamma.value = mix(pa.gamma, pb.gamma, w) * mix(1, DREAD.gamma, dt);
    SKY.skyMix.value = out.w;

    const ha = skies[sa].horizon;
    const hb = skies[sb].horizon;
    const hz = Math.min(1, mix(A.haze, B.haze, w) + W.haze);
    // Haze is the horizon's own colour lifted toward white, never a new one.
    const lift = 0.34 + 0.2 * W.haze;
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

    out.near = mix(A.near, B.near, w) * W.near * mix(1, DREAD.near, dread);
    out.far = mix(A.far, B.far, w) * W.far * mix(1, DREAD.far, dread);
    // Below about 62 m the Protector arrives faster than you can read what is
    // in front of you. Weather and dread stack, so the floor is on the product.
    out.far = Math.max(out.far, 62);
    out.near = Math.min(out.near, out.far * 0.45);
    if (gorge) { out.near = 30; out.far = 210; }

    out.sun.setHex(A.sun).lerp(_c.setHex(B.sun), w);
    out.sun.r *= T.sun[0] * mix(1, DREAD.sun[0], dread);
    out.sun.g *= T.sun[1] * mix(1, DREAD.sun[1], dread);
    out.sun.b *= T.sun[2] * mix(1, DREAD.sun[2], dread);
    out.sunI = mix(A.sunI, B.sunI, w) * W.sun;

    const ka = norm[sa] * mix(A.amb, B.amb, w) * W.amb * (1 - w);
    const kb = norm[sb] * mix(A.amb, B.amb, w) * W.amb * w;
    const da = skies[sa].sh;
    const db = skies[sb].sh;
    for (let n = 0; n < 9; n++) {
      const v = out.sh[n];
      for (let i = 0; i < 3; i++) {
        _v[i] = (da[n][i] * ka + db[n][i] * kb) * T.amb[i] * mix(1, DREAD.amb[i], dread);
      }
      v.set(_v[0], _v[1], _v[2]);
    }
    out.night = T.night;
    // How much of the air you can see lit. Rain and cloud take the beams away.
    out.beams = gorge ? 0 : mix(A.beams || 0, B.beams || 0, w) * W.sun * (1 - 0.6 * T.night) * mix(1, 0.7, dread);
    out.wet = W.wet;
    out.snow = W.snow;
    out.envI = 0.42 * W.amb * T.amb[1] * mix(1, 0.55, dread);
    // What is left of the sky as something to be mirrored: the same factors the
    // ambient light has just had, so a wet stone and its shaded side agree - but
    // dimmed by the weather as far as the sky you SEE is. The ambient light is
    // kept up in the rain so you can find your way; a wet road that mirrors a
    // brighter sky than the one over it looks dusty instead of wet.
    const ref = mix(A.amb, B.amb, w) * Math.pow(W.tint, 2.2);
    out.skyL.set(ref * T.amb[0] * mix(1, DREAD.amb[0], dread), ref * T.amb[1] * mix(1, DREAD.amb[1], dread), ref * T.amb[2] * mix(1, DREAD.amb[2], dread));
    out.cloud = gorge ? 0 : mix(A.cloud, B.cloud, w) * W.cloud * (1 - 0.7 * T.night);
    out.canopy = gorge ? 0 : mix(A.canopy || 0, B.canopy || 0, w) * (1 - 0.5 * W.wet) * (1 - 0.4 * T.night);
    out.wind = mix(A.wind, B.wind, w) * W.wind;
    out.biomeA = _m.a;
    out.biomeB = _m.b;
    out.w01 = w;
    out.biome = w > 0.5 ? _m.b : _m.a;
    return out;
  }
  return { out, resolve };
}
