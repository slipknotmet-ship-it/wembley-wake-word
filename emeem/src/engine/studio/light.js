/**
 * engine/studio/light.js - how a studio picture is lit.
 *
 * Everybody's light is made by look.js and everybody's film by grade.js, and both
 * are set for a phone held in the sun: bright in the shade, pale in the distance,
 * so that you can find your way at arm's length. On a large screen in a room the
 * same numbers look flat. Here the sun is stronger and the shade deeper and bluer,
 * the haze begins farther off, the beams between the trunks stand out from the air
 * round them, and the town has just had a shower, so that its houses stand upside
 * down in the street.
 *
 * It only ever turns numbers that are there already, after the two others have
 * worked them out and before anybody reads them, so the hour, the weather, the
 * border between two places and the dread all still do what they did. It costs
 * nothing to draw, so a page that has to step down from studio keeps it: the light
 * must not change in the middle of a run.
 *
 * Only a page that begins at studio fetches this, and nobody else's numbers pass
 * through it.
 */

/**
 * Per place, all of them factors on what is there.
 * sun, tone   how strong it is, and its colour
 * amb         what is left of the light from the sky, red green and blue
 * near        where the haze begins
 * cloud       how much of the sun a cloud takes
 * ref         how brightly things mirror the sky
 * wet         not a factor: how wet the ground is on a clear day, 0 to 0.5
 * beams       how much of the air is seen lit, `mist` how much there is of it
 * sky, deep   the photograph behind it all: its colour, and how far its middle tones go down
 * leaf        where a roof of branches lets the sun through: two heights of a slow noise.
 *             Few and narrow gaps make shafts; many make a white wall
 * sat, curve  the film: its colour, and by how much harder it is
 * glow        how far bright things spill over
 */
export const PLACES = [
  /* forest   */ { sun: 1.55, tone: [1.05, 1.0, 0.88], amb: [0.62, 0.70, 0.82], near: 1.7, cloud: 1, ref: 1.0, wet: 0, sky: [0.56, 0.62, 0.64], deep: 1.45, beams: 1.25, mist: 1.2, leaf: [0.57, 0.62], sat: 1.06, curve: 0.08, glow: 1.6 },
  /* mountain */ { sun: 1.50, tone: [1.04, 1.0, 0.92], amb: [0.62, 0.72, 0.90], near: 1.5, cloud: 1.35, ref: 1.1, wet: 0, sky: [0.90, 0.94, 1.0], deep: 1.25, beams: 1.4, mist: 1, leaf: [0.47, 0.58], sat: 1.10, curve: 0.08, glow: 1.6 },
  /* beach    */ { sun: 1.20, tone: [1.05, 1.0, 0.90], amb: [0.62, 0.76, 0.98], near: 1.4, cloud: 1, ref: 1.1, wet: 0, sky: [0.94, 0.97, 1.0], deep: 1.20, beams: 1.4, mist: 1, leaf: [0.47, 0.58], sat: 1.10, curve: 0.08, glow: 1.6 },
  /* city     */ { sun: 3.20, tone: [1.16, 1.0, 0.76], amb: [0.58, 0.68, 0.84], near: 1.7, cloud: 1, ref: 1.25, wet: 0.48, sky: [0.92, 0.86, 0.80], deep: 1.30, beams: 1.6, mist: 0.8, leaf: [0.47, 0.58], sat: 1.14, curve: 0.08, glow: 2.1 },
];

const mix = (a, b, t) => a + (b - a) * t;

export function createLight() {
  /** What the present spot makes of the table. Read by the film as well, so it is worked out once. */
  const now = { k: 0, beams: 1, mist: 1, sat: 1, curve: 0, glow: 1, leaf: [0.47, 0.58] };
  const t = [1, 1, 1];
  const a = [1, 1, 1];
  // Between two places, asked some fifteen times a frame: so not a function made afresh each time.
  let from = PLACES[0];
  let into = PLACES[0];
  let share = 0;
  const to = (n) => mix(from[n], into[n], share);

  /**
   * @param {object} L  look.js's answer, which is changed in place   @param {object} SKY  atmosphere.js's uniforms, likewise
   * @param {object} LYING  field.js's: how wet the ground is at four spots along the road, likewise
   * @param {number} first  which place the first of those spots is in, or -1 where it is the same everywhere
   */
  function light(L, SKY, LYING, first) {
    // The gorge is a set with lights of its own.
    now.k = L.gorge ? 0 : 1;
    if (!now.k) return;
    const A = PLACES[L.biomeA];
    const B = PLACES[L.biomeB];
    const w = L.w01;
    from = A; into = B; share = w;
    for (let i = 0; i < 3; i++) { t[i] = mix(A.tone[i], B.tone[i], w); a[i] = mix(A.amb[i], B.amb[i], w); }
    // By night there is little enough to see by, and under a lid of cloud there is no
    // sun to make stronger: those keep more of what they had.
    const dark = L.night;
    const lid = Math.max(L.wet, L.snow);
    const open = (1 - 0.8 * dark) * (1 - 0.85 * lid);
    L.sunI *= mix(1, to('sun'), open);
    L.sun.r *= mix(1, t[0], open); L.sun.g *= mix(1, t[1], open); L.sun.b *= mix(1, t[2], open);
    for (let i = 0; i < L.sh.length; i++) { const v = L.sh[i]; v.x *= mix(1, a[0], open); v.y *= mix(1, a[1], open); v.z *= mix(1, a[2], open); }
    L.near = Math.min(L.near * mix(1, to('near'), 1 - 0.5 * lid), L.far * 0.5);
    const s = SKY.skyTint.value;
    s.x *= mix(1, mix(A.sky[0], B.sky[0], w), open); s.y *= mix(1, mix(A.sky[1], B.sky[1], w), open); s.z *= mix(1, mix(A.sky[2], B.sky[2], w), open);
    SKY.skyGamma.value *= mix(1, to('deep'), open);
    L.cloud = Math.min(0.8, L.cloud * to('cloud'));
    L.skyL.multiplyScalar(to('ref'));
    // Half wet at most: past that the rain rings begin, and there is no rain.
    L.wet = Math.max(L.wet, to('wet') * (1 - L.snow));
    const K = LYING.uWetK.value;
    const C = LYING.uSnowK.value;
    for (let i = 0; i < 4; i++) K.setComponent(i, first < 0 ? L.wet : Math.max(K.getComponent(i), PLACES[(first + i) % 4].wet * (1 - C.getComponent(i))));
    now.beams = mix(1, to('beams'), 1 - 0.5 * lid);
    now.mist = mix(1, to('mist'), 1 - lid);
    now.sat = mix(1, to('sat'), 1 - lid);
    now.curve = to('curve') * (1 - 0.7 * dark);
    now.glow = to('glow');
    for (let i = 0; i < 2; i++) now.leaf[i] = mix(A.leaf[i], B.leaf[i], w);
  }

  /** @param {object} U  grade.js's uniforms   @param {object} air  and what it says is in the air */
  function film(U, air) {
    if (!now.k) return;
    U.uTone.value.x *= now.sat;
    U.uTone.value.y = Math.min(0.75, U.uTone.value.y + now.curve);
    air.sun *= now.beams;
    air.mist *= now.mist;
  }

  return { light, film, now, places: PLACES };
}
