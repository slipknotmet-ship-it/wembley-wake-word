import * as THREE from 'three';
import { createSurface, grainTexture, track } from './propkit.js';
import { patchOf } from '../engine/atmosphere.js';

/**
 * EMEEM - what the car is made of: paint, trim, lenses, glass, and the shade
 * underneath.
 *
 * Every vertex brings along how much sky it can see (aBake.x, worked out when the
 * car was built). It dims the light and the reflections alike, and that is most
 * of what makes the arches, the gaps and the cabin look deep.
 */

/* ---------------------------------------------------------------- crumpling */

/**
 * Crumpling, shared by everything bolted to the shell so that a bumper goes in
 * with the wing behind it. aDent is front, back, left, right, 0..1 each.
 */
const DENT_VERT = /* glsl */`
attribute vec4 aDent;
varying float vDent;
vec3 crumple( vec3 p ) {
  float n = sin( p.x * 9.0 + p.y * 7.0 ) * 0.5 + sin( p.x * 19.0 - p.y * 13.0 + p.z * 5.0 ) * 0.35;
  float front = aDent.x * smoothstep( -1.40, -2.13, p.z );
  float back = aDent.y * smoothstep( 1.45, 2.13, p.z );
  p.z += front * ( 0.21 + 0.07 * n ) - back * ( 0.18 + 0.06 * n );
  p.y += ( front + back ) * ( 0.035 * n - 0.02 );
  // The front lid folds up in the middle, as they do.
  float fold = aDent.x * smoothstep( -0.85, -1.15, p.z ) * smoothstep( -1.90, -1.50, p.z ) * smoothstep( 0.55, 0.64, p.y ) * smoothstep( 0.56, 0.30, abs( p.x ) );
  p.y += fold * ( 0.10 * ( 1.0 - abs( p.z + 1.40 ) * 2.2 ) + 0.018 * n );
  float side = p.x < 0.0 ? aDent.z : aDent.w;
  float flank = side * smoothstep( 0.60, 0.84, abs( p.x ) ) * exp( - ( p.z - 0.05 ) * ( p.z - 0.05 ) * 2.6 );
  p.x -= sign( p.x ) * flank * ( 0.085 + 0.035 * n );
  vDent = max( max( front, back ), max( flank, fold ) );
  return p;
}`;

const FACET = /* glsl */`
if ( vDent > 0.02 ) {
  // Creased metal: the light has to follow the folds, not the shape it was.
  vec3 fN = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
  if ( dot( fN, normal ) < 0.0 ) fN = - fN;
  normal = normalize( mix( normal, fN, min( 0.55, vDent * 0.9 ) ) );
}`;

function addDent(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${DENT_VERT}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = crumple( transformed );');
  if (!/varying float vDent/.test(sh.fragmentShader)) {
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vDent;');
  }
}

/** The baked shade: on light from the sky, on reflections, and a little on the sun. */
const shaded = (ao, coat) => /* glsl */`#include <aomap_fragment>
{
  float sky = ${ao};
  float nv = saturate( dot( normal, normalize( vViewPosition ) ) );
  float open = saturate( pow( nv + sky, exp2( -16.0 * material.roughness - 1.0 ) ) - 1.0 + sky );
  reflectedLight.indirectDiffuse *= sky;
  reflectedLight.indirectSpecular *= open;
  reflectedLight.directDiffuse *= mix( 1.0, smoothstep( 0.0, 0.45, sky ), 0.6 );
  reflectedLight.directSpecular *= smoothstep( 0.02, 0.35, sky );
  ${coat ? '#ifdef USE_CLEARCOAT\n  // The sky in the picture is no brighter than paper. The one over a real car is.\n  clearcoatSpecularIndirect *= open * 2.6;\n  clearcoatSpecularDirect *= smoothstep( 0.02, 0.35, sky );\n#endif' : ''}
}`;

/* ------------------------------------------------------------------- paint */

/**
 * THE GAPS BETWEEN PANELS ARE WORKED OUT, NOT MODELLED. One is four millimetres
 * wide: a pixel or less in play, and as triangles it would cost thousands and
 * shimmer. But neither is it a painted line: the metal rolls over into it on both
 * sides, so the light bends at the edge and the gap itself sees no sky.
 *
 * gapAt() is the distance to the nearest one, signed: negative inside the panel.
 */
const LINES = /* glsl */`
/** Sheet metal folds along lines, and lies nearly flat between them. */
float crease( vec3 p ) {
  vec2 q = p.xz + vec2( p.y * 0.8, p.y * 1.1 );
  q += 0.16 * vec2( sin( q.y * 7.0 + 0.6 ), sin( q.x * 8.0 + 2.1 ) );
  float a = abs( sin( q.x * 7.3 + q.y * 2.2 ) ), b = abs( sin( q.y * 6.1 - q.x * 3.4 + 0.8 ) ), c = abs( sin( q.x * 5.0 + q.y * 9.5 + 2.0 ) );
  return 1.0 - min( a, min( b * 1.15 + 0.04, c * 1.3 + 0.10 ) );
}
float corner( vec2 q, float r ) { return length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - r; }
float gapAt( vec3 p, vec3 n ) {
  float ax = abs( p.x ), best = 1.0, d;
  if ( p.y > ( p.z > 0.0 ? 0.625 : 0.58 ) && n.y > 0.25 ) {
    if ( p.z < -0.5 ) {
      // The front lid, in the valley between the wings, back to the screen.
      float t = clamp( ( p.z + 1.85 ) / 1.15, 0.0, 1.0 );
      d = corner( vec2( ax - ( 0.400 + 0.125 * t ), p.z + 0.752 - 0.40 * p.x * p.x ) + 0.045, 0.045 );
      if ( abs( d ) < abs( best ) ) best = d;
    } else if ( p.z > 1.0 ) {
      // The engine lid, down to the lamps.
      d = corner( vec2( ax - 0.425 + 0.045 * ( p.z - 1.2 ), 1.205 - p.z ) + 0.050, 0.050 );
      if ( abs( d ) < abs( best ) ) best = d;
    }
  }
  if ( p.x < -0.6 && abs( p.z + 0.79 ) < 0.14 && p.y > 0.7 ) {
    // The filler flap, round when you look straight at it, on the driver's wing.
    vec3 q = p - vec3( -0.753, 0.843, -0.790 );
    const vec3 out1 = vec3( -0.733, 0.680, -0.045 );
    d = length( q - out1 * dot( q, out1 ) ) - 0.066;
    if ( abs( d ) < abs( best ) ) best = d;
  }
  if ( ax > 0.62 && abs( p.z + 0.05 ) < 0.8 ) {
    // The door: square in front, and behind leaning with the curve of the hip.
    float z = p.z + 0.045 - 0.05 * ( p.y - 0.6 ) * step( 0.0, p.z );
    d = corner( abs( vec2( z, p.y - 1.088 ) ) - vec2( 0.515, 0.80 ) + 0.060, 0.060 );
    if ( abs( d ) < abs( best ) ) best = d;
  }
  return best;
}`;

/**
 * Clear-coated paint. Black rubber let into a painted bumper is part of the same
 * mesh (aBake.y is 0 on it), and so is everything else on the far models.
 * @param {number} level quality tier. The lowest gets one coat of plain gloss:
 * the second is a whole extra look-up of the sky per pixel.
 */
export function createPaint(level) {
  const rich = level > 0;
  const params = { color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: rich ? 1.6 : 1.5 };
  const mat = rich
    ? new THREE.MeshPhysicalMaterial({ ...params, clearcoat: 1, clearcoatRoughness: 0.03 })
    : new THREE.MeshStandardMaterial(params);
  const u = { uGrain: { value: grainTexture() } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    addDent(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 surf;
attribute vec4 aBake;
attribute vec4 aTint;
varying vec3 vCar;
varying vec3 vCarN;
varying vec4 vLook;
varying vec4 vTint;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCar = position;
vCarN = normal;
vLook = vec4( surf, aBake.xy );
vTint = aTint;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
varying vec3 vCar;
varying vec3 vCarN;
varying vec4 vLook;
varying vec4 vTint;
uniform sampler2D uGrain;
float gGap;
float gLine;
float gPx;
float gScuff;
float gPaint;
${LINES}`)
      .replace('#include <color_fragment>', /* glsl */`
{
  gPaint = step( 0.5, vLook.w );
  float nv = saturate( dot( normalize( vNormal ), normalize( vViewPosition ) ) );
  diffuseColor.rgb = mix( vColor.rgb, vTint.rgb, gPaint );
  // Metallic paint is brightest looked at straight and falls away toward the edge.
  diffuseColor.rgb *= mix( 1.0, mix( 0.50, 1.30, nv * sqrt( nv ) ), vTint.a * gPaint );
  // How much of the car one pixel covers, in metres.
  gPx = length( fwidth( vCar ) ) * 0.7;
  gLine = gapAt( vCar, vCarN );
  const float w = 0.0021;
  // Never thinner than the screen can show, but fainter instead.
  gGap = gPaint * ( 1.0 - smoothstep( w, w + gPx, abs( gLine ) ) ) * min( 1.0, 2.0 * w / gPx + 0.06 );
  diffuseColor.rgb *= 1.0 - 0.93 * gGap;
  // Road dust, only along the very bottom: this is somebody's pride and joy.
  vec4 g1 = texture2D( uGrain, vCar.zy * 1.7 );
  float dust = smoothstep( 0.47, 0.20, vCar.y + ( g1.r - 0.5 ) * 0.20 ) * ( 0.16 + 0.16 * g1.g );
  // Thrown up off the tyres, so most of it lies behind them.
  dust += 0.16 * g1.g * smoothstep( 0.62, 0.25, vCar.y ) * ( smoothstep( 0.42, 0.0, abs( vCar.z + 0.72 ) ) + smoothstep( 0.45, 0.0, abs( vCar.z - 1.62 ) ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.20, 0.17, 0.13 ), dust );
  // Where it has been hit the paint has come off in patches, most of all along the
  // creases: grey primer under it, scratched.
  float fold = crease( vCar );
  float hurt = smoothstep( 0.60, 0.72, vDent * ( 0.22 + 0.10 * smoothstep( 0.88, 1.0, fold ) ) + g1.r * 0.62 );
  float lines = texture2D( uGrain, vec2( vCar.z * 0.7, vCar.y * 5.0 ) ).g;
  hurt = max( hurt, smoothstep( 0.66, 0.76, lines ) * smoothstep( 0.03, 0.40, vDent ) );
  hurt *= gPaint;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.16, 0.17 ) * ( 0.6 + 0.8 * g1.g ), hurt * 0.85 );
  gScuff = max( hurt, dust );
}`)
      .replace('#include <roughnessmap_fragment>', `
float roughnessFactor = mix( vLook.x, ${rich ? 'mix( 0.42, 0.34, vTint.a )' : '0.20'}, gPaint );
roughnessFactor = mix( roughnessFactor, 0.78, max( gGap, gScuff ) );`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix( vLook.y, vTint.a * 0.62, gPaint ) * ( 1.0 - max( gScuff, gGap ) );')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${FACET}
${rich ? /* glsl */`
vec3 gRoll = vec3( 0.0 );
if ( vDent > 0.02 ) {
  float h = vDent * 0.014 * crease( vCar );
  vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition );
  vec3 r1 = cross( py, normal ), r2 = cross( normal, px );
  float det = dot( px, r1 );
  vec3 up = ( dFdx( h ) * r1 + dFdy( h ) * r2 ) * sign( det ) / max( abs( det ), 1e-12 );
  normal = normalize( normal - up * min( 1.0, 1.2 / max( length( up ), 1e-4 ) ) );
}
if ( gPaint > 0.5 && gPx < 0.005 && abs( gLine ) < 0.02 ) {
  // The edge of the panel, rolled over into the gap.
  vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition );
  vec3 r1 = cross( py, normal ), r2 = cross( normal, px );
  float det = dot( px, r1 );
  vec3 away = ( dFdx( gLine ) * r1 + dFdy( gLine ) * r2 ) * sign( det ) / max( abs( det ), 1e-12 );
  gRoll = - sign( gLine ) * away * 0.85 * smoothstep( 0.0060, 0.0021, abs( gLine ) ) * smoothstep( 0.005, 0.002, gPx );
  normal = normalize( normal + gRoll );
}
if ( vTint.a > 0.0 && gPaint > 0.5 && gPx < 0.003 ) {
  // Aluminium flakes under the lacquer, each lying at its own small angle.
  vec3 cell = floor( vCar * 900.0 );
  vec3 flake = fract( sin( vec3( dot( cell, vec3( 12.99, 78.23, 37.72 ) ), dot( cell, vec3( 39.35, 11.14, 83.15 ) ), dot( cell, vec3( 73.16, 52.24, 9.15 ) ) ) ) * 43758.5 ) - 0.5;
  normal = normalize( normal + flake * 0.34 * vTint.a * smoothstep( 0.003, 0.0008, gPx ) );
}` : ''}`)
      .replace('#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>
#ifdef USE_CLEARCOAT
  clearcoatNormal = vDent > 0.02 ? normal : normalize( clearcoatNormal + gRoll );
#endif`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoat *= gPaint * ( 1.0 - max( gGap, gScuff * 0.9 ) );
#endif`)
      .replace('#include <aomap_fragment>', shaded('vLook.z * ( 1.0 - 0.95 * gGap )', true));
  };
  mat.customProgramCacheKey = () => `emeem-car-paint-${rich ? 1 : 0}`;
  return track(mat);
}

/* -------------------------------------------------------------------- trim */

/**
 * The shared workshop surface, with its bright work polished: the grain that
 * makes leather leather turns a chrome ring a finger thick into a rope.
 * @param {boolean} wheels true for what turns: it does not crumple, has tread
 * worn into it, and is dark in the top of the arch whichever way round it is.
 */
export function createTrim(wheels, o) {
  const mat = createSurface({ params: { envMapIntensity: 1.3 }, ...o });
  const inner = patchOf(mat);
  mat.onBeforeCompile = (sh, r) => {
    inner(sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aBake;\nvarying float vSky;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vSky = aBake.x;
${wheels ? /* glsl */`
#ifdef USE_INSTANCING
  float above = ( mat3( modelMatrix ) * ( mat3( instanceMatrix ) * position ) ).y;
  // Under the arch: the top of the wheel, and the more the deeper in.
  vSky = sqrt( vSky );
  vSky *= 1.0 - 0.80 * smoothstep( -0.10, 0.30, above ) * smoothstep( 0.095, 0.01, position.x );
#endif` : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSky;')
      .replace('mix( 0.14, 1.0,', 'mix( 0.0, 1.0,')
      .replace('vec4 grain = grainAt( vObj * uGrainScale );', 'vec4 grain = mix( grainAt( vObj * uGrainScale ), vec4( 0.62, 0.5, 0.0, 0.5 ), max( vSurf.y * 0.85, 1.0 - smoothstep( 0.30, 0.46, vSurf.x ) ) );\n// Looked after: no scratches, which on leather would be cracks.\ngrain.b = 0.0;')
      .replace('#include <aomap_fragment>', shaded(wheels ? 'vSky' : '( 0.10 + 0.90 * vSky )', false));
    if (wheels) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `
{
  float rad = length( vObj.yz );
  float tyre = step( 0.84, vSurf.x ) * step( 0.212, rad );
  // Cuts across the tread, slanting in toward the middle from both sides.
  float turn = atan( vObj.z, vObj.y ) * 11.14;
  float cut = abs( fract( turn + abs( vObj.x + 0.004 ) * 9.0 ) - 0.5 );
  float block = smoothstep( 0.30, 0.313, rad ) * step( abs( vObj.x ), 0.080 );
  float soft = clamp( fwidth( turn ) * 1.5, 0.02, 0.5 );
  vSkyCut = block * ( 1.0 - smoothstep( 0.07, 0.07 + soft, cut ) ) * ( 1.0 - soft );
  diffuseColor.rgb *= 1.0 - 0.6 * vSkyCut;
  // Worn grey where it meets the road, and dust baked onto the wall.
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.055, 0.050, 0.044 ), tyre * ( 0.30 * block + 0.22 * grain.r ) );
}
#include <roughnessmap_fragment>`).replace('#include <common>', '#include <common>\nfloat vSkyCut;');
      return;
    }
    addDent(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${FACET}`);
  };
  mat.customProgramCacheKey = () => `emeem-car-trim-${wheels ? 0 : 1}`;
  return mat;
}

/* ------------------------------------------------------------------ lenses */

/** The headlamps: middle, and how far back they lean. The same as in tools/car. */
const HEAD = { x: 0.565, y: 0.642, z: -1.890, r: 0.0885, lean: 0.198 };

/**
 * Glass with something behind it. The sheet on the outside is smooth and takes
 * the sky; the light that goes through it meets, a few centimetres in, a mirrored
 * bowl behind a headlamp or moulded prisms behind the coloured ones. Where that
 * is depends on where you stand, which is what makes it look deep.
 */
export function createLens(level) {
  const rich = level > 0;
  const params = { vertexColors: true, roughness: 0.12, metalness: 0, envMapIntensity: 1.1 };
  const mat = rich ? new THREE.MeshPhysicalMaterial({ ...params, clearcoat: 1, clearcoatRoughness: 0.03 }) : new THREE.MeshStandardMaterial(params);
  const c = Math.sin(HEAD.lean).toFixed(4), s = Math.cos(HEAD.lean).toFixed(4);
  mat.onBeforeCompile = (sh) => {
    addDent(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 surf;
attribute vec4 aLamp;
attribute vec4 aBake;
varying float vLit;
varying float vKind;
varying float vSky;
varying vec3 vCar;
varying vec3 vRay;
varying vec3 vAx;
varying vec3 vAy;
varying vec3 vAz;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vKind = surf.x;
vLit = vKind < 0.5 ? aLamp.x : vKind < 1.5 ? aLamp.y : vKind < 2.5 ? aLamp.z : vKind < 3.5 ? aLamp.w : 0.0;
vSky = aBake.x;
vCar = position;
#ifdef USE_INSTANCING
  mat4 whole = modelMatrix * instanceMatrix;
#else
  mat4 whole = modelMatrix;
#endif
// A turn and a shift and no scale: its own transpose takes the eye back into the car.
vRay = position - ( cameraPosition - whole[ 3 ].xyz ) * mat3( whole );
vAx = mat3( viewMatrix ) * whole[ 0 ].xyz;
vAy = mat3( viewMatrix ) * whole[ 1 ].xyz;
vAz = mat3( viewMatrix ) * whole[ 2 ].xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vLit;
varying float vKind;
varying float vSky;
varying vec3 vCar;
varying vec3 vRay;
varying vec3 vAx;
varying vec3 vAy;
varying vec3 vAz;
vec3 gBehind;
float gMirror;
float gBurn;`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
{
  vec3 ray = normalize( vRay );
  float px = length( fwidth( vCar ) ) * 0.7;
  gMirror = 0.0;
  if ( vKind < 0.5 ) {
    // ---- a headlamp: into the bowl, bent a little by the flutes in the glass
    vec3 q = vCar - vec3( sign( vCar.x ) * ${HEAD.x.toFixed(4)}, ${HEAD.y.toFixed(4)}, ${HEAD.z.toFixed(4)} );
    const vec3 up = vec3( 0.0, ${s}, ${c} ), axis = vec3( 0.0, ${c}, -${s} );
    vec2 at = vec2( q.x, dot( q, up ) ) / ${HEAD.r.toFixed(4)};
    vec3 r = vec3( ray.x, dot( ray, up ), dot( ray, axis ) );
    r.xy *= 0.67 / max( - r.z, 0.35 );
    float fine = smoothstep( 0.0060, 0.0015, px );
    float flute = sin( at.x * 46.0 );
    r.x += 0.16 * flute * fine;
    r.y += 0.05 * sin( at.y * 23.0 ) * fine;
    vec2 hit = at;
    for ( int i = 0; i < 3; i ++ ) hit = at + r.xy * 0.85 * max( 0.0, 1.0 - dot( hit, hit ) );
    float d = length( hit );
    vec3 n = normalize( vec3( - hit * 1.45, 1.0 ) );
    gBehind = n.x * vec3( 1.0, 0.0, 0.0 ) + n.y * up + n.z * axis;
    gMirror = 1.0;
    // A cap over the bulb, and the dark line round the rim where the bowl ends.
    float cap = smoothstep( 0.19, 0.16, d ) * smoothstep( 0.02, 0.07, d + 0.02 );
    float rim = smoothstep( 0.90, 1.0, length( at ) );
    diffuseColor.rgb = mix( vec3( 0.86, 0.88, 0.90 ), vec3( 0.20 ), max( cap * 0.8, rim * 0.85 ) );
    diffuseColor.rgb *= 0.86 + 0.14 * flute * fine;
    gBurn = ( 0.16 + 1.9 * exp( - d * d * 5.0 ) ) * ( 0.80 + 0.20 * flute * fine ) * ( 1.0 - rim );
  } else {
    // ---- a moulded one: ribs and prisms on the inside of the plastic
    bool front = vCar.z < 0.0;
    float along = front ? vCar.x : vCar.x + sign( vCar.x ) * ( 2.0 - vCar.z ) * 0.8;
    vec2 at = vec2( along, vCar.y ) + vec2( ray.x - sign( vCar.x ) * ray.z * 0.5 * step( 1.9, abs( along ) + 1.2 ), ray.y ) * 0.010;
    vec2 size = front ? vec2( 0.0085, 0.030 ) : vKind > 3.5 ? vec2( 0.0072, 0.0072 ) : vec2( 0.016, 0.0078 );
    float show = smoothstep( 0.55, 0.16, px / size.y );
    vec2 f = fract( at / size ) - 0.5;
    vec2 tilt = f * 1.5 * show;
    gBehind = front ? vec3( tilt, -1.0 ) : vec3( tilt.x, tilt.y, 1.0 );
    float groove = 1.0 - 0.45 * show * smoothstep( 0.36, 0.5, max( abs( f.x ), abs( f.y ) ) );
    float deep = 0.55 + 0.45 * saturate( dot( normalize( gBehind ), - ray ) );
    diffuseColor.rgb *= groove * deep * ( vKind > 2.5 && vKind < 3.5 || vKind > 4.5 ? 0.80 : 0.95 );
    // The bulb, somewhere behind the middle of its own piece.
    float mid = vKind < 1.5 ? 0.598 : vKind < 2.5 ? ( front ? 0.565 : 0.690 ) : 0.522;
    vec2 from = vec2( abs( vCar.x ) - mid, vCar.y - ( front ? 0.468 : 0.664 ) ) / vec2( front ? 0.060 : 0.036, 0.034 );
    gBurn = ( 0.34 + 1.5 * exp( - dot( from, from ) ) ) * groove;
  }
}`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gMirror;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${FACET}
normal = normalize( mat3( vAx, vAy, vAz ) * normalize( gBehind ) );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// Lit, the middle burns out toward white and the edge keeps its colour.
totalEmissiveRadiance = mix( vColor.rgb, vec3( 1.0, 0.95, 0.84 ), gMirror ) * vLit * gBurn * 2.6 + vec3( vLit * 0.30 * max( 0.0, gBurn - 1.0 ) );
// Unlit plastic still glows a little: daylight comes back off the prisms.
totalEmissiveRadiance += vColor.rgb * 0.05 * ( 1.0 - gMirror );`)
      .replace('#include <aomap_fragment>', shaded('max( vSky, 0.35 )', true));
  };
  mat.customProgramCacheKey = () => `emeem-car-lens-${rich ? 1 : 0}`;
  return track(mat);
}

/* ------------------------------------------------------------ glass, shade */

/** The screen: clear face on, sky at a slant, green at the cut edge. */
export function createScreen() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xbfd4d0, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4,
  });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aBake;\nvarying float vEdge;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = 1.0 - aBake.x;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vEdge;')
      .replace('#include <opaque_fragment>', `
float rim = pow( 1.0 - abs( dot( normalize( vViewPosition ), normal ) ), 3.0 );
float edge = vEdge * vEdge * vEdge;
outgoingLight = mix( outgoingLight, outgoingLight + vec3( 0.010, 0.045, 0.030 ), edge );
diffuseColor.a = clamp( diffuseColor.a + rim * 0.55 + edge * 0.22 + dot( totalSpecular, vec3( 0.42 ) ), 0.0, 0.85 );
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'emeem-car-screen';
  return track(mat);
}

/** Ambient shade on the road, the shape of the car. */
export function createShade() {
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;\nvarying vec2 vC;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = position.xz;\nvGlow = aGlow;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vC;')
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
// A rounded box, a little narrower at the nose, and blackest at the tyres.
vec2 q = abs( vC ) - vec2( 0.53 + 0.02 * sign( vC.y ), 1.72 );
float d = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 );
float dk = 1.0 - smoothstep( -0.25, 0.80, d );
vec2 foot = abs( vec2( abs( vC.x ) - 0.71, abs( vC.y + 0.089 ) - 1.136 ) ) - vec2( 0.055, 0.05 );
float tyre = 1.0 - smoothstep( 0.0, 0.16, length( max( foot, 0.0 ) ) );
float a = max( dk * dk * 0.90, tyre * 0.88 );
// Light spills out from under the sills and dies within a stride.
float g = vGlow * smoothstep( 0.02, 0.30, d ) * ( 1.0 - smoothstep( 0.30, 0.95, d ) );
g = g * 0.62;
gl_FragColor.rgb = vec3( 1.0, 0.80, 0.42 ) * g / max( g + a * ( 1.0 - g ), 1e-4 );
gl_FragColor.a = g + a * ( 1.0 - g );`)
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\ngl_FragColor.a *= 1.0 - smoothstep( fogNear, fogFar, length( vFogDir ) );\n#endif');
  };
  mat.customProgramCacheKey = () => 'emeem-car-shade';
  return track(mat);
}
