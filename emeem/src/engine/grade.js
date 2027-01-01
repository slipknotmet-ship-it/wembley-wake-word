import * as THREE from 'three';
import { biomeMix, keepCityHidden } from '../world/biome.js';
import { HOURS, WEATHERS, newSky, skyOver } from '../core/seasons.js';

/**
 * engine/grade.js - what film each place was shot on, and what is in its air.
 *
 * look.js decides what the light IS. This decides how it was photographed: the
 * forest on something warm and green, the mountain cold and hard, the beach
 * gold with teal in its shadows, the city steel by day with amber in the lights.
 * A colourist's four wheels per place, blended across every border at the same
 * spot the sky blends, and leaned on by the hour, the weather and the dread.
 *
 * TWO THINGS ARE NOT GRADED. Sweets are recognised by colour, at a run, so
 * strong colours keep their hue and only follow the light and dark. And the
 * Protector's skin is known from his portrait, which is never graded, so he
 * keeps his own inside a ball that travels with him. So does the hand.
 */

/**
 * lift   added to the blacks          gamma  below 1 opens the mid tones
 * gain   multiplies the whites        sat    1 is untouched
 * curve  0..1, how hard the film is   shade / shine  what the dark and the light lean to
 */
const PLACE = [
  /* forest   */ { lift: [-0.004, 0.004, -0.002], gamma: [1.07, 1.06, 1.09], gain: [1.04, 1.02, 0.99], sat: 1.03, curve: 0.34, shade: [0.90, 1.02, 0.98], shine: [1.04, 1.01, 0.95] },
  /* mountain */ { lift: [-0.006, -0.002, 0.004], gamma: [1.10, 1.06, 1.01], gain: [1.01, 1.02, 1.05], sat: 1.03, curve: 0.36, shade: [0.90, 0.98, 1.10], shine: [0.99, 1.00, 1.04] },
  /* beach    */ { lift: [0.000, 0.001, 0.004], gamma: [1.02, 1.03, 1.07], gain: [1.05, 1.01, 0.96], sat: 1.04, curve: 0.32, shade: [0.90, 1.00, 1.08], shine: [1.04, 1.01, 0.96] },
  /* city     */ { lift: [-0.006, 0.000, 0.008], gamma: [0.97, 0.94, 0.90], gain: [1.06, 1.02, 0.98], sat: 1.00, curve: 0.38, shade: [0.88, 0.98, 1.12], shine: [1.07, 1.01, 0.89] },
];
/** The hour and the weather lean on it; they never replace it. */
const HOUR = {
  day: { sat: 1, curve: 0, shade: [1, 1, 1], shine: [1, 1, 1], gamma: 1 },
  dusk: { sat: 1.06, curve: -0.10, shade: [0.98, 0.98, 1.05], shine: [1.05, 0.99, 0.94], gamma: 0.92 },
  // Night is already dark. Any more contrast and you could not see where to run.
  night: { sat: 0.94, curve: -0.12, shade: [0.94, 0.99, 1.10], shine: [1.0, 1.0, 1.02], gamma: 0.92 },
  dawn: { sat: 1.03, curve: -0.08, shade: [0.96, 0.98, 1.06], shine: [1.04, 0.99, 0.97], gamma: 0.94 },
};
const SKY = {
  clear: { sat: 1, curve: 0, cool: 0, damp: 1 },
  rain: { sat: 0.88, curve: 0.04, cool: 0.6, damp: 1.25 },
  snow: { sat: 0.90, curve: -0.04, cool: 0.5, damp: 1.25 },
  fog: { sat: 0.90, curve: -0.08, cool: 0.2, damp: 1.9 },
};
/** The rows in the order of the weights core/seasons.js gives: as in look.js, a sum never jumps. */
const H4 = HOURS.map((k) => HOUR[k]);
const S4 = WEATHERS.map((k) => SKY[k]);
const sum = (rows, w, key) => rows[0][key] * w[0] + rows[1][key] * w[1] + rows[2][key] * w[2] + rows[3][key] * w[3];
const sum3 = (rows, w, key, i) => rows[0][key][i] * w[0] + rows[1][key][i] * w[1] + rows[2][key][i] * w[2] + rows[3][key][i] * w[3];

/**
 * The air, per place. Mist is thin water hanging low: `mist` is how much of it a
 * metre holds at the ground, `fall` how fast it thins going up, `bank` how far it
 * gathers into drifts instead of lying even, and `leaf` how much the canopy you
 * cannot see breaks the sun into separate shafts.
 */
const AIR = [
  /* forest   */ { mist: 0.020, fall: 0.11, bank: 0.85, leaf: 1.0, sun: 1.9 },
  /* mountain */ { mist: 0.007, fall: 0.22, bank: 0.95, leaf: 0.0, sun: 0.7 },
  /* beach    */ { mist: 0.003, fall: 0.25, bank: 0.80, leaf: 0.0, sun: 0.6 },
  /* city     */ { mist: 0.036, fall: 0.30, bank: 1.00, leaf: 0.0, sun: 0.8 },
];

/** Where the sky blends, so the two change together. See SKY_LOOKAHEAD in look.js. */
const LOOKAHEAD = 12;
/** How far to bow a straight line to pass through where pow() puts the middle grey. */
const BOW = 1.34;
const mix = (a, b, t) => a + (b - a) * t;

export const GRADE_PARS = /* glsl */`
uniform vec3 uLift; uniform vec3 uGamma; uniform vec3 uGain; uniform vec3 uShade; uniform vec3 uShine; uniform vec3 uTone;
const vec3 LUMA = vec3( 0.299, 0.587, 0.114 );
// Works on what the eye will see, not on light: lift and gamma are judged by eye.
vec3 grade( vec3 c, float own ) {
	vec3 g = max( c * uGain + uLift * ( 1.0 - c ), 0.0 );
	g += ( g * g - g ) * uGamma;                 // a gamma this close to 1 is a gentle bow, and this is one
	float y = dot( g, LUMA );
	g *= mix( uShade, vec3( 1.0 ), smoothstep( 0.0, 0.55, y ) ) * mix( vec3( 1.0 ), uShine, smoothstep( 0.45, 1.0, y ) );
	y = dot( g, LUMA );
	g = mix( vec3( y ), g, uTone.x );
	g = clamp( g, 0.0, 1.0 );
	g = mix( g, g * g * ( 3.0 - 2.0 * g ), uTone.y );
	float hi = max( c.r, max( c.g, c.b ) ), lo = min( c.r, min( c.g, c.b ) );
	// What is kept keeps its own colour, and takes some of the light and dark.
	own = max( own, smoothstep( 0.45, 0.75, hi - lo ) );
	vec3 kept = c * mix( 1.0, dot( g, LUMA ) / max( dot( c, LUMA ), 0.02 ), 0.35 );
	return mix( c, mix( g, min( kept, 1.0 ), own ), uTone.z );
}`;

export function createGrade() {
  const uniforms = {
    uLift: { value: new THREE.Vector3() },
    uGamma: { value: new THREE.Vector3() },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uShade: { value: new THREE.Vector3(1, 1, 1) },
    uShine: { value: new THREE.Vector3(1, 1, 1) },
    uTone: { value: new THREE.Vector3(1, 0, 1) },     // saturation, curve, how much of all this
  };
  const air = { mist: 0, fall: 0.1, bank: 0, leaf: 0, sun: 1 };
  const _m = { a: 0, b: 0, w: 0 };
  const T = newSky();

  function resolve(dread, x, z, env) {
    skyOver(env, x, z - LOOKAHEAD, T);
    const H = T.hour;
    const S = T.air;
    keepCityHidden(x, z, biomeMix(x, z - LOOKAHEAD, _m));
    let w = Number.isFinite(_m.w) ? _m.w : 0;
    if (T.slow) { _m.a = T.biomeA; _m.b = T.biomeB; w = T.w; }
    // The gorge under the falls is mountain country whatever stands above it.
    if (env && env.scene === 'falls') { _m.a = _m.b = 1; w = 0; }
    const A = PLACE[_m.a];
    const B = PLACE[_m.b];
    const cold = sum(S4, S, 'cool');
    const open = sum(H4, H, 'gamma');
    // Under snow every place is printed the way the mountain is: warm whites are for sand.
    const white = T.road ? 0.8 * Math.min(1, T.cover * 1.25) * (1 - 0.8 * H[1]) : 0;
    for (let i = 0; i < 3; i++) {
      const cool = 1 + cold * (i === 2 ? 0.05 : i === 0 ? -0.05 : 0);
      uniforms.uLift.value.setComponent(i, mix(A.lift[i], B.lift[i], w));
      uniforms.uGamma.value.setComponent(i, (mix(A.gamma[i], B.gamma[i], w) * open - 1) * BOW);
      uniforms.uGain.value.setComponent(i, mix(mix(A.gain[i], B.gain[i], w), PLACE[1].gain[i], white));
      uniforms.uShade.value.setComponent(i, mix(A.shade[i], B.shade[i], w) * sum3(H4, H, 'shade', i) * cool);
      // As he gets angrier the highlights go to ember and the greens drain out.
      uniforms.uShine.value.setComponent(i, mix(mix(A.shine[i], B.shine[i], w), PLACE[1].shine[i], white) * sum3(H4, H, 'shine', i) * cool * mix(1, i === 0 ? 1.05 : i === 1 ? 0.96 : 0.92, dread));
    }
    uniforms.uTone.value.x = mix(A.sat, B.sat, w) * sum(H4, H, 'sat') * sum(S4, S, 'sat') * mix(1, 0.92, dread);
    uniforms.uTone.value.y = Math.max(0, mix(A.curve, B.curve, w) + sum(H4, H, 'curve') + sum(S4, S, 'curve') + 0.08 * dread);

    const P = AIR[_m.a];
    const Q = AIR[_m.b];
    air.mist = mix(P.mist, Q.mist, w) * sum(S4, S, 'damp');
    air.fall = mix(P.fall, Q.fall, w);
    air.bank = mix(P.bank, Q.bank, w);
    air.leaf = mix(P.leaf, Q.leaf, w);
    air.sun = mix(P.sun, Q.sun, w);
    // Sun in the mist is lovely over dark needles. Over snow, which is as bright as the
    // mist already, all it does is rub the ground out.
    if (T.road) { const k = Math.min(1, T.cover * 1.25); air.mist *= 1 - 0.45 * k; air.sun *= 1 - 0.62 * k; }
    if (env && env.scene === 'falls') air.mist = 0;  // the set brings its own spray
    return air;
  }

  return { uniforms, air, resolve };
}
