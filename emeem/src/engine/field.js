import * as THREE from 'three';
import { BIOME_LEAD, BIOME_BAND, BIOME_WARP_A, BIOME_WARP_K } from '../world/biome.js';

/**
 * engine/field.js - HOW WET AND HOW WHITE IT IS, HERE.
 *
 * Every surface of the world asks two numbers, uWet and uSnow. They used to be one
 * answer for everywhere, which is right inside a level and wrong on a road that
 * runs from a green wood into deep winter: the snow would grow under your feet,
 * all at once, as far as you can see.
 *
 * So both are a place's own now. core/seasons.js writes down what lies at four
 * spots of the road, a band apart; the same S-curve it uses itself joins them here;
 * and a place keeps its snow from the moment it comes out of the haze until it is
 * behind you. You see the snow line lie across the mountain, and you walk over it.
 *
 * NOBODY HAS TO KNOW. A shader that declares `uniform float uSnow` or `uWet` and
 * was handed the shared ones (FIELD in world/ground.js) has the word rewritten on
 * its way to the chip (see atmosphere.js, which sees every shader go by). Whoever
 * brings a uWet of their own, like the Protector's skin, keeps it.
 */
export const LYING = {
  uWet: { value: 0 },                                  // where you stand, for who cannot ask
  uSnow: { value: 0 },
  uSnowK: { value: new THREE.Vector4(0, 0, 0, 0) },    // at the middle of four bands in a row
  uWetK: { value: new THREE.Vector4(0, 0, 0, 0) },
  uLieFrom: { value: 0 },                              // how far along the road the first one is
};

const f = (v) => { const s = String(v); return s.includes('.') || s.includes('e') ? s : `${s}.0`; };

/** Snow in x and wet in y at a spot of the world. The twin of snowLies() and wetLies(). */
export const LYING_PARS = /* glsl */`
uniform vec4 uSnowK;
uniform vec4 uWetK;
uniform float uLieFrom;
vec2 lyingAt( vec2 p ) {
	float u = ( sin( p.x * ${f(BIOME_WARP_K)} ) * ${f(BIOME_WARP_A)} - p.y - uLieFrom ) * ${f(+(1 / BIOME_BAND).toFixed(8))};
	vec3 s = smoothstep( 0.0, 1.0, vec3( u, u - 1.0, u - 2.0 ) );
	return vec2( uSnowK.x + dot( uSnowK.yzw - uSnowK.xyz, s ), uWetK.x + dot( uWetK.yzw - uWetK.xyz, s ) );
}
`;
/** Metres between the four spots, and where the first of them may be. */
export const KNOT = BIOME_BAND;
export const KNOT0 = BIOME_LEAD + BIOME_BAND / 2;

const MAIN = /void\s+main\s*\(\s*(?:void)?\s*\)\s*\{/;
/**
 * Turns the two words into the place's own, in the pixel stage. Without haze there
 * is no telling where a pixel is, and then it is what it was: one number for all.
 */
export function layDown(shader) {
  const u = shader.uniforms;
  const snow = u.uSnow === LYING.uSnow;
  const wet = u.uWet === LYING.uWet;
  if (!snow && !wet) return;
  let src = shader.fragmentShader;
  const a = snow && src.includes('uniform float uSnow;');
  const b = wet && src.includes('uniform float uWet;');
  if (!a && !b) return;
  const has = src.includes('vec2 lyingAt(');
  const say = (word) => `\n#ifdef USE_FOG\nfloat g${word};\n#define u${word} g${word}\n#else\nuniform float u${word};\n#endif\n`;
  if (a) src = src.replace('uniform float uSnow;', say('Snow'));
  if (b) src = src.replace('uniform float uWet;', say('Wet'));
  src = src.replace(MAIN, `${has ? '' : LYING_PARS}
void main() {
#ifdef USE_FOG
	{ vec2 lies = lyingAt( cameraPosition.xz + vFogDir.xz );${a ? ' gSnow = lies.x;' : ''}${b ? ' gWet = lies.y;' : ''} }
#endif
`);
  shader.fragmentShader = src;
  Object.assign(u, LYING);
}
