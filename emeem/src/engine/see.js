import { Vector3, Vector4 } from 'three';
import { patchOf } from './atmosphere.js';

/**
 * engine/see.js
 *
 * The camera sits five metres behind the hand, and it does not turn. Whatever
 * stands in those five metres - a building you have just run round, or him, in
 * the last seconds of a chase - hides the one thing you need to see. So things
 * that can stand there open up, softly, around where the hand is.
 *
 * Only for materials that ask, because throwing pixels away costs a phone the
 * early depth test on everything drawn with them: buildings and the Protector,
 * not trees or rocks, which are never wide enough to hide you for long.
 */
export const SEE = { value: new Vector4(0, 0, 0, 0) };   // hand x, y in pixels, its distance, radius in pixels
/** Moves the pattern of holes on, frame by frame, where frames are added together. Nought where they are not. */
const TURN = { value: 0 };
const _v = new Vector3();

const PARS = /* glsl */`
  uniform vec4 uSee; uniform float uSeeTurn;
`;
const MAIN = /* glsl */`
  if ( uSee.w > 0.0 ) {
    float seeK = 1.0 - smoothstep( 0.45, 1.0, distance( gl_FragCoord.xy, uSee.xy ) / uSee.w );
    seeK *= 1.0 - smoothstep( uSee.z - 1.5, uSee.z - 0.7, 1.0 / gl_FragCoord.w );
    if ( seeK * 0.92 > fract( 52.9829189 * fract( dot( gl_FragCoord.xy + 5.588238 * uSeeTurn, vec2( 0.06711056, 0.00583715 ) ) ) ) ) discard;
  }
`;
/** Nobody uses the alpha of a solid thing. This leaves word there, for upscale.js, that it is one of those that open.
 *  A third, and there are only four steps of it: a hair drawn over it may add some without making it solid again. */
const MARK = /* glsl */`
  if ( uSee.w > 0.0 && uSeeTurn > 0.5 ) gl_FragColor.a = 1.0 / 3.0;
`;

/** Lets a material open up. Keeps whatever patch it already carries. */
export function seeThrough(mat) {
  if (!mat || mat.userData.seeThrough) return mat;
  mat.userData.seeThrough = true;
  const patch = patchOf(mat);
  const key = mat.customProgramCacheKey;
  const was = key.call(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    patch.call(mat, shader, renderer);
    shader.uniforms.uSee = SEE;
    shader.uniforms.uSeeTurn = TURN;
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `${PARS}void main() {${MAIN}`);
    // Asked of the material, not of three's OPAQUE, which cloth cut out by coverage does not have.
    if (!mat.transparent) shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>${MARK}`);
  };
  mat.customProgramCacheKey = () => `${was}|see`;
  return mat;
}

/**
 * Aims it at the hand for the frame about to be drawn; `on` false closes it.
 * `melt` says the upscaler is adding frames up: then the holes change places on
 * every one of them and come out as glass. Otherwise they stay put, because dots
 * that swarm are worse than dots that do not. `wide` is how wide the opening is: with
 * the camera far back to look at him, hardly wider than the hand.
 */
export function aimSeeThrough(on, camera, at, buffer, melt = false, wide = 1) {
  if (!on) { SEE.value.w = 0; return; }
  _v.set(at.x, at.y + 0.6, at.z).applyMatrix4(camera.matrixWorldInverse);
  const depth = -_v.z;
  if (!(depth > 0.5)) { SEE.value.w = 0; return; }
  _v.applyMatrix4(camera.projectionMatrix);
  TURN.value = melt ? (TURN.value % 64) + 1 : 0;
  SEE.value.set((_v.x * 0.5 + 0.5) * buffer.x, (_v.y * 0.5 + 0.5) * buffer.y, depth, buffer.y * 0.36 * wide);
}
