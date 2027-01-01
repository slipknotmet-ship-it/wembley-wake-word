import * as THREE from 'three';
import { settle, SNOW_ON } from './snow.js';
import { FIELD } from './ground.js';
import { giveMatter, giveLeaf, grain, WIND_PARS, BUILD, MATTER } from '../engine/matter.js';

/**
 * world/trees.js - the wood.
 *
 * Every tree here was a real one. tools/trees/bake.mjs takes the scans apart and
 * keeps four things: the trunk unrolled, a dozen boughs photographed, a list of
 * which bough grows where, and the whole crown seen from eight sides.
 *
 * NEAR, a crown is its real branches, each wearing a photographed bough. IN THE
 * MIDDLE the small ones are left out. FAR OFF it is one card with the view that
 * faces you. The trunk stays a solid thing at any distance, because it is what
 * you run into and it has to stand where the collider does.
 *
 * ONE BEND. No two trees may look alike, and a tree may not jump when it changes
 * from one level to the next. So everything that makes a tree itself - where it
 * stands, how tall, where its crown begins, which way it leans, how it is bent
 * and how the wind has it - is sixteen numbers, and one piece of shader that
 * trunk, crown, far card and shadow all share.
 */

/** Numbers for each tree, in the order the shader takes them. */
const STRIDE = 16;
/** Anything less than this tall changes level nearer by, in proportion. */
const SMALL = 6.5;

const POSE = /* glsl */`
attribute vec4 iAt;      // where it stands, and its turn
attribute vec4 iSize;    // height, width of the crown, radius of the foot, where the crown begins
attribute vec4 iBend;    // how far the top is bent over, and how much it leans for each metre of height
attribute vec4 iTint;    // its own colour, and 1 for a pine
varying vec3 vPW; varying vec3 vPN; varying vec4 vTint;
uniform float uTime;
${WIND_PARS}
/** Where the middle of the tree is, this high up. Nothing at the foot: that is where you run into it. */
vec2 sway( float h ) {
  float t = clamp( ( h - 1.6 ) / iSize.x, 0.0, 1.0 );
  float ph = iAt.x * 0.31 + iAt.z * 0.17;
  vec2 o = iBend.zw * h + iBend.xy * t * t + vec2( sin( ph * 7.0 + t * 7.0 ) - sin( ph * 7.0 ), cos( ph * 5.0 + t * 6.0 ) - cos( ph * 5.0 ) ) * 0.11 * min( 1.0, t * 3.0 );
  float g = gustAt( iAt.xz );
  float w = t * t * iSize.x * 0.05;
  return o + w * ( vec2( sin( uTime * 0.8 + ph ) * 0.14, cos( uTime * 0.7 + ph * 1.3 ) * 0.10 ) + WIND * g * ( 0.75 + 0.2 * sin( uTime * 3.1 + ph * 5.0 ) ) );
}
vec3 turned( vec3 p ) { float c = cos( iAt.w ), s = sin( iAt.w ); return vec3( p.x * c + p.z * s, p.y, p.z * c - p.x * s ); }
`;

/** Which level of detail a tree is at is decided by how far it is from here, smoothly, every frame. */
const LEVELS = /* glsl */`
uniform vec2 uEye;       // where the camera stands
uniform vec4 uBand;      // it comes in between the first two distances and goes out between the last two
varying vec2 vLevel;
/** @returns false when there is nothing of it to draw */
bool level() {
  float d = distance( iAt.xz, uEye ) * max( 1.0, ${SMALL.toFixed(1)} / iSize.x );   // a little tree is far away sooner
  // First the new one comes in, and only then the old one goes: in between there is never a hole.
  vLevel = vec2( smoothstep( uBand.x, mix( uBand.x, uBand.y, 0.6 ), d ), smoothstep( mix( uBand.z, uBand.w, 0.4 ), uBand.w, d ) );
  return vLevel.x > 0.0 && vLevel.y < 1.0;
}
`;
/**
 * Both levels are drawn while one turns into the other. Where the chip keeps several samples of a
 * pixel it is given fewer of them (FRINGE); where frames are added up instead, this leaves pixels
 * out. Dots that nobody adds up would be seen.
 */
const DITHER = /* glsl */`
  #if ! defined( ALPHA_TO_COVERAGE ) || defined( texture )
  #ifdef texture
    vec2 dq = gl_FragCoord.xy + 5.588238 * floor( mod( uTime * 60.0 + 23.0, 64.0 ) );   // a different few each frame
  #else
    vec2 dq = gl_FragCoord.xy;
  #endif
  { float di = fract( 52.9829189 * fract( dot( dq, vec2( 0.06711056, 0.00583715 ) ) ) );
    if ( di >= vLevel.x || di < vLevel.y ) discard; }
  #endif
`;
const FRAG_PARS = /* glsl */`
varying vec3 vPW; varying vec3 vPN; varying vec4 vTint;
uniform float uTime; uniform float uWet; uniform float uSnow;
`;
/** Needles thin out as their picture shrinks, and a crown would get bald with distance. This puts back what was lost. */
const COVER = (k) => /* glsl */`{
  vec2 tx = vMapUv * uTexels; vec2 dx = dFdx( tx ), dy = dFdy( tx );
  float da = max( dot( dx, dx ), dot( dy, dy ) ), db = min( dot( dx, dx ), dot( dy, dy ) );
  diffuseColor.a *= 1.0 + ${k} * max( 0.0, 0.5 * log2( min( da, db * 16.0 ) + 1e-6 ) );
  // A card seen edge-on is a line of dots. The other cards of the same bough face you.
  diffuseColor.a *= 1.0 - smoothstep( 36.0, 180.0, da / max( db, 1e-6 ) );
}`;
/**
 * Where the needles end there is no edge, only fewer needles. With several samples to a pixel
 * the chip can be told how many; where frames are added up instead, a different few each time.
 */
const FRINGE = (cut) => /* glsl */`
  #ifdef ALPHA_TO_COVERAGE
    #ifdef texture
      { float fn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + 5.588238 * floor( mod( uTime * 60.0, 64.0 ) ), vec2( 0.06711056, 0.00583715 ) ) ) );
        if ( diffuseColor.a < mix( 0.10, ${cut.toFixed(2)}, fn ) ) discard; diffuseColor.a = 1.0; }
    #else
      diffuseColor.a = clamp( ( diffuseColor.a - 0.06 ) * ${(1.04 / cut).toFixed(2)}, 0.0, 1.0 ) * vLevel.x * ( 1.0 - vLevel.y );
      if ( diffuseColor.a < 0.1 ) discard;
    #endif
  #endif
`;
/**
 * The shade of a wood is the shade UNDER the crowns. Up where the needles are the sun gets in, more
 * and more toward the top, and through them: that is the glow you see when you look its way.
 */
const SUN_UP = /* glsl */`#include <lights_pars_begin>
varying float vUp;
float crownSun( vec3 w ) { return mix( cloudAt( w ), 1.0, 0.30 + 0.60 * smoothstep( 0.0, 0.55, vUp ) ); }
`;
/**
 * Rain darkens it. Snow lies in tufts on the upper side of every bough, thickest where the sky can see
 * it: at the tips and up in the crown, hardly any down by the trunk. `up` is how far this spot looks up,
 * `open` how much sky it sees.
 */
const WEATHER = (up, open, leaf = true) => /* glsl */`
  diffuseColor.rgb *= mix( 1.0, 0.62, uWet );
  if ( uSnow > 0.01 ) {
    float vHash = fract( vTint.g * 37.0 );
    vec3 lies = vec3( 0.0, ${up}, 0.0 );
    ${settle('vPW', 'lies', 0.02, leaf)}
    sn *= smoothstep( 0.05, 0.50, ${open} );
    diffuseColor.rgb = mix( diffuseColor.rgb, ${SNOW_ON}, sn );
  }
`;

/** Where a point of the crown is. `position` is in metres of the scan, standing straight. */
const CROWN = /* glsl */`
uniform vec2 uCrown;     // the lowest and the highest leaf of the scan
attribute vec2 leaf;     // how much sky it sees; how far out on its bough it is
vec3 crownAt( vec3 p, float thin ) {
  float h = iSize.w + ( p.y - uCrown.x ) / ( uCrown.y - uCrown.x ) * ( iSize.x - iSize.w );
  vec3 q = turned( vec3( p.x, 0.0, p.z ) ) * iSize.y * thin;
  float ph = p.x * 2.1 + p.z * 1.7 + iAt.x;
  float g = gustAt( iAt.xz + q.xz );
  q.y = h + leaf.y * leaf.y * ( 0.025 * sin( uTime * 1.7 + ph ) + g * 0.10 * sin( uTime * 6.0 + ph * 3.0 ) );
  q.xz += sway( h );
  return q + iAt.xyz;
}
`;

/** The scans were lit by a lamp. Needles under a sky are duller than that, and less green. */
const LEAF = new THREE.Color().setRGB(1.06, 0.93, 1.04);

function crownMaterial(tex, crown, eye, band) {
  const lean = BUILD.lean;
  const m = new THREE.MeshLambertMaterial({ map: tex.leavesD, normalMap: lean ? null : tex.leavesN, color: LEAF, alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true });
  const own = { ...FIELD, uCrown: { value: crown }, uEye: eye, uBand: { value: band }, uTexels: { value: texels(tex.leavesD) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE}${LEVELS}${CROWN}varying float vSky; varying float vUp;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = turned( normal );')
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = crownAt( position, 1.0 );
        vPW = transformed; vPN = objectNormal; vTint = iTint; vSky = leaf.x; vUp = ( position.y - uCrown.x ) / ( uCrown.y - uCrown.x );
        if ( ! level() ) transformed = vec3( 0.0, -1e4, 0.0 );`);
    s.fragmentShader = giveLeaf(s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}varying vec2 vLevel; varying float vSky; uniform vec2 uTexels;`)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        ${COVER('0.03')}
        ${DITHER}
        diffuseColor.rgb *= vTint.rgb * vSky;
        ${WEATHER('normalize( vPN ).y', 'vSky')}`)
      .replace('#include <alphatest_fragment>', FRINGE(0.86))
      .replace('#include <normal_fragment_begin>', /* glsl */`
        vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;
        gThin = smoothstep( 0.05, 0.7, vSky );`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        #ifdef USE_NORMALMAP_TANGENTSPACE
        { vec4 q = texture2D( normalMap, vNormalMapUv );
          mat3 tb = getTangentFrame( - vViewPosition, normal, vNormalMapUv );
          normal = normalize( tb * vec3( ( q.xy * 2.0 - 1.0 ) * 0.75, 0.75 ) );
          gThin = q.b * smoothstep( 0.03, 0.55, vSky ); }
        #endif`)
      .replace('#include <lights_pars_begin>', SUN_UP)
      .replace('#include <lights_fragment_begin>', '#define cloudAt crownSun\n#include <lights_fragment_begin>\n#undef cloudAt'));
  };
  m.customProgramCacheKey = () => 'emeem-tree-crown';
  return m;
}

/**
 * What a crown looks like to the sun: its largest boughs, needles and all, moved by
 * the same wind. What they throw on the ground and on the next trunk is their own shape.
 */
function shadeMaterial(tex, crown) {
  const d = new THREE.MeshDepthMaterial({ map: tex.leavesD, alphaTest: 0.42, side: THREE.DoubleSide });
  const own = { ...FIELD, uCrown: { value: crown } };
  d.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    // A wood this thick would shade its floor completely: boughs lie over boughs. So there are gaps, and they
    // run the way the sun does, or the next bough down would close them. They belong to the tree and not to
    // the ground: when it sways, the light between the needles wanders with it.
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${POSE}${CROWN}uniform vec2 uSlant; varying vec2 vGap;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = crownAt( position, 0.92 ); vGap = transformed.xz - sway( transformed.y - iAt.y ) - uSlant * transformed.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tNoise; varying vec2 vGap;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec4 gn = textureLod( tNoise, vGap * 0.062, 0.0 ); diffuseColor.a *= 1.6 - 1.6 * smoothstep( 0.53, 0.63, gn.b * 0.72 + gn.a * 0.28 ); }`);
  };
  d.customProgramCacheKey = () => 'emeem-tree-shade';
  return d;
}

function trunkMaterial(tex) {
  const m = new THREE.MeshLambertMaterial({ map: tex.barkD, normalMap: tex.barkN });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FIELD);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE}attribute vec2 leaf; varying vec4 vLook;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = turned( normal );')
      .replace('#include <begin_vertex>', /* glsl */`
        // The foot is as big as the trunk is thick, whatever the height of the tree above it.
        float ft = min( iSize.z * 10.0, iSize.x * 0.55 );
        float tall = position.y < 1.0 ? position.y * ft : mix( ft, iSize.x * ( iSize.w > 99.0 ? 1.0 : 0.95 ), position.y - 1.0 );
        vec3 transformed = turned( vec3( position.x, 0.0, position.z ) ) * iSize.z;
        transformed.y = tall; transformed.xz += sway( tall ); transformed += iAt.xyz;
        vPW = transformed; vPN = objectNormal; vTint = iTint;
        // Inside the crown it is dark.
        vLook = vec4( mix( 1.0, 0.42, smoothstep( iSize.w - 0.5, iSize.w + ( iSize.x - iSize.w ) * 0.35, tall ) ), leaf.x, tall, tall / ( iSize.z * 10.0 ) );`);
    s.fragmentShader = giveMatter(s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}varying vec4 vLook; vec2 barkAt;`)
      .replace('#include <map_fragment>', /* glsl */`
        // The picture is the lowest few metres, and has to do for the rest: from there its plain upper
        // half goes up and down. Worked out here and not at the corners, which are metres apart.
        { float bu = vLook.w; if ( bu > 0.98 ) bu = 0.98 - 0.46 * abs( fract( ( bu - 0.98 ) / 0.92 - 0.5 ) * 2.0 - 1.0 ) ;
          barkAt = vec2( vMapUv.x, ( vMapUv.y + 1.0 - clamp( bu, 0.01, 0.99 ) ) * 0.5 ); }
        #define vNormalMapUv barkAt
        diffuseColor *= texture2D( map, barkAt );
        // Down in the gorge of the waterfall trees stand on ledges: there the ground is where their own foot is.
        float footed = vPW.y < -2.0 ? vLook.z * 2.5 : vPW.y;
        float gFurrow = 0.5, gFurrowX = 0.0, gFurrowY = 0.0;
        if ( MATTER_ON ) {
          // Bark splits as the trunk grows: long plates, half a metre high, with dark cracks between them. Too big
          // for the photograph, which shows one and a half metres of a thinner tree, and never the same twice.
          float fd = length( vPW - cameraPosition );
          if ( fd < 34.0 ) {
            vec2 fq = vec2( vMapUv.x, vLook.z * 0.085 + vTint.g * 7.0 );
            float fl = max( 2.4, log2( fd * 0.9 ) );
            gFurrow = textureLod( tNoise, fq, fl ).r;
            float soft = 1.0 - smoothstep( 20.0, 34.0, fd );
            gFurrowX = ( textureLod( tNoise, fq + vec2( 0.016, 0.0 ), fl ).r - gFurrow ) * soft;
            gFurrowY = ( textureLod( tNoise, fq + vec2( 0.0, 0.016 ), fl ).r - gFurrow ) * soft;
            diffuseColor.rgb *= mix( 1.0, mix( 0.42, 1.22, smoothstep( 0.34, 0.60, gFurrow ) ), soft );
          }
          // Lichen, on the side the weather comes from.
          float li = textureLod( tNoise, vec2( vMapUv.x * 1.0 + 0.3, vLook.z * 0.05 + vTint.g * 3.0 ), 3.5 ).g;
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.155, 0.185, 0.115 ), smoothstep( 0.52, 0.68, li ) * 0.55 * smoothstep( -0.4, 0.6, vPN.x * 0.8 - vPN.z * 0.3 ) * ( 1.0 - vTint.a * 0.6 ) );
        }
        { float l = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) );
          // A pine sheds its grey bark further up, and is the colour of a fox underneath.
          vec3 fox = l * vec3( 2.1, 1.12, 0.62 ) + vec3( 0.035, 0.012, 0.0 );
          diffuseColor.rgb = mix( diffuseColor.rgb, fox, vTint.a * smoothstep( 1.8, 6.5, vLook.z + l * 9.0 - 1.0 ) * 0.85 );
          diffuseColor.rgb *= vTint.rgb * vLook.x * 1.25;
          // Moss climbs out of the ground, further where the bark is wet and cracked.
          float ms = ( 1.0 - smoothstep( 0.05, 0.95, footed + l * 3.2 - 0.25 ) ) * smoothstep( -0.9, 0.5, normalize( vPN ).z * -0.6 + normalize( vPN ).x * 0.5 );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.075, 0.115, 0.022 ) * ( 0.55 + l * 5.0 ), ms * 0.75 * step( vTint.a, 1.5 ) );
        }
        diffuseColor.rgb *= mix( 0.38, 1.0, smoothstep( -0.05, 0.85, footed ) );
        diffuseColor.rgb *= mix( 1.0, 0.62, uWet );
        if ( uSnow > 0.01 ) {
          // Snow on whatever looks up, a collar where the drift has reached the foot, and, in the thick of
          // winter, plastered into the bark down the side the weather comes from.
          vec3 tn = normalize( vPN );
          float rag = ( gFurrow - 0.5 ) * 0.9 + textureLod( tNoise, vPW.xy * 0.31 + vPW.z * 0.17, 2.0 ).a - 0.5;
          float on = smoothstep( 0.5, 0.85, tn.y );
          on = max( on, smoothstep( -0.02, 0.20, uSnow * 0.24 + rag * 0.24 - max( footed, 0.0 ) ) );
          on = max( on, smoothstep( 0.55, 0.95, tn.x * 0.85 + tn.z * 0.35 + rag * 0.8 ) * smoothstep( 0.5, 1.0, uSnow ) * 0.85 );
          diffuseColor.rgb = mix( diffuseColor.rgb, ${SNOW_ON}, on * smoothstep( 0.0, 0.3, uSnow ) );
        }`))
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        diffuseColor.rgb *= mix( 0.45, 1.15, gOcc );
        if ( MATTER_ON ) {
          vec3 ar = normalize( cross( vec3( 0.0, 1.0, 0.0 ), vPN ) + 1e-4 );
          normal = normalize( normal - ( viewMatrix * vec4( ar * gFurrowX * 5.5 + vec3( 0.0, gFurrowY * 2.2, 0.0 ), 0.0 ) ).xyz );
          gRough = clamp( gRough + ( 0.5 - gFurrow ) * 0.5, 0.25, 1.0 );
        }
        ${grain('vPW', 'vPN', '3.4', '1.3')}
        // Rain runs down the plates and leaves the cracks dry; moss only gets darker.
        gRough = mix( gRough, gRough * 0.28 + 0.14, uWet * smoothstep( 0.35, 0.65, gFurrow + 0.1 ) );`);
  };
  m.customProgramCacheKey = () => 'emeem-tree-trunk';
  return m;
}

/** The far card: one crown, turned to face you, showing the two views nearest to the one you have. */
function farMaterial(tex, views, eye, band) {
  const m = new THREE.MeshLambertMaterial({ map: tex.farD, normalMap: BUILD.lean ? null : tex.farN, color: LEAF, alphaTest: 0.34, side: THREE.DoubleSide, alphaToCoverage: true });
  const own = { ...FIELD, uView: { value: views.at }, uShape: { value: views.shape }, uWide: { value: views.wide }, uEye: eye, uBand: { value: band }, uTexels: { value: texels(tex.farD) } };
  const n = views.at.length / 4;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${POSE}${LEVELS}
        attribute float iKind;
        uniform vec4 uView[ ${n * 2} ]; uniform vec4 uShape[ ${n} ]; uniform float uWide[ ${n * 5} ];
        varying float vUp; varying vec2 vOther; varying float vTurn; varying vec3 vRight; varying vec3 vTo;`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        int ik = int( iKind + 0.5 );
        vec2 to = normalize( cameraPosition.xz - iAt.xz + vec2( 1e-4, 0.0 ) );
        vec3 objectNormal = normalize( vec3( to.x + to.y * position.x * 0.9, 0.35, to.y - to.x * position.x * 0.9 ) );`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec4 shape = uShape[ ik ];                   // half its width, how tall the picture is, its lower edge, its lowest leaf
        int row = int( position.y * 4.0 + 0.5 );
        float wide = uWide[ ik * 5 + row ] * position.x;
        float up = position.y * shape.y + shape.z; vUp = position.y;
        float h = iSize.w + ( up - shape.w ) / ( shape.z + shape.y - shape.w ) * ( iSize.x - iSize.w );
        vec3 right = vec3( to.y, 0.0, - to.x );
        vec3 transformed = iAt.xyz + right * wide * shape.x * iSize.y + vec3( to.x, 0.0, to.y ) * iSize.z * 1.6;   // in front of its own trunk
        transformed.y += h; transformed.xz += sway( h );
        vPW = transformed; vPN = objectNormal; vTint = iTint; vRight = ( viewMatrix * vec4( right, 0.0 ) ).xyz; vTo = ( viewMatrix * vec4( to.x, 0.0, to.y, 0.0 ) ).xyz;
        // Which side of it that is, counted in eighths of a turn.
        float c = cos( iAt.w ), sn = sin( iAt.w );
        float a = atan( to.x * c - to.y * sn, to.x * sn + to.y * c ) * ${(4 / Math.PI).toFixed(6)};
        a = mod( a + 8.0, 8.0 );
        float i0 = floor( a ), i1 = mod( i0 + 1.0, 8.0 );
        vTurn = smoothstep( 0.22, 0.78, a - i0 );
        vec4 v0 = uView[ ik * 2 ], v1 = uView[ ik * 2 + 1 ];
        vec2 uvIn = vec2( wide * 0.5 + 0.5, 1.0 - position.y ) * v0.zw;
        vMapUv = v0.xy + vec2( mod( i0, 4.0 ), floor( i0 / 4.0 ) ) * v1.xy + uvIn;
        vOther = v0.xy + vec2( mod( i1, 4.0 ), floor( i1 / 4.0 ) ) * v1.xy + uvIn;
        if ( ! level() ) transformed = vec3( 0.0, -1e4, 0.0 );`);
    s.fragmentShader = giveLeaf(s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}varying vec2 vLevel; uniform vec2 uTexels; varying vec2 vOther; varying float vTurn; varying vec3 vRight; varying vec3 vTo;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec4 fa = texture2D( map, vMapUv ), fb = texture2D( map, vOther );
        fa.a *= 1.0 - vTurn; fb.a *= vTurn;
        diffuseColor = vec4( ( fa.rgb * fa.a + fb.rgb * fb.a ) / max( fa.a + fb.a, 1e-3 ), fa.a + fb.a );
        ${COVER('0.05')}
        ${DITHER}
        float leansUp = 0.35;
        #ifdef USE_NORMALMAP_TANGENTSPACE
          if ( uSnow > 0.01 ) leansUp = mix( texture2D( normalMap, vMapUv ).y, texture2D( normalMap, vOther ).y, vTurn ) * 2.0 - 1.0;
        #endif
        diffuseColor.rgb *= vTint.rgb;
        ${WEATHER('leansUp', '0.35 + 0.5 * vUp', tex.farN && !BUILD.lean ? true : 'far')}`)
      .replace('#include <alphatest_fragment>', FRINGE(0.80))
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal; gThin = 0.5;')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        #ifdef USE_NORMALMAP_TANGENTSPACE
        { vec3 q = mix( texture2D( normalMap, vMapUv ).xyz, texture2D( normalMap, vOther ).xyz, vTurn );
          vec2 e = q.xy * 2.0 - 1.0;
          normal = normalize( vRight * e.x + ( viewMatrix * vec4( 0.0, e.y, 0.0, 0.0 ) ).xyz + vTo * sqrt( max( 0.05, 1.0 - dot( e, e ) ) ) );
          gThin = q.z; }
        #endif`)
      .replace('#include <lights_pars_begin>', SUN_UP)
      .replace('#include <lights_fragment_begin>', '#define cloudAt crownSun\n#include <lights_fragment_begin>\n#undef cloudAt'));
  };
  m.customProgramCacheKey = () => 'emeem-tree-far';
  return m;
}

const texels = (t) => { const d = t && t.image; return new THREE.Vector2((d && d.width) || 1024, (d && d.height) || 1024); };

/**
 * A few dry needles in the air. Where each of them is follows from the time alone, so nothing is
 * worked out here while you play. Brown, and lit like everything else: nothing that could be taken
 * for a light.
 */
function needles(n, group) {
  const g = new THREE.InstancedBufferGeometry();
  const q = new THREE.PlaneGeometry(0.075, 0.011);
  for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, q.attributes[k]);
  g.setIndex(q.index);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-50), 4);
  g.setAttribute('iDrop', at);
  g.instanceCount = n;
  const m = new THREE.MeshLambertMaterial({ color: 0x4f3a20, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FIELD);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 iDrop; uniform float uTime;\n${WIND_PARS}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );')
      .replace('#include <begin_vertex>', /* glsl */`
        float round = uTime / 13.0 + iDrop.w, t = fract( round ) * 13.0, no = floor( round ) + iDrop.w * 31.0;
        vec2 away = fract( sin( no * vec2( 12.99, 78.23 ) ) * 437.58 ) - 0.5;      // not twice from the same twig
        float y = iDrop.y - t * 0.85;
        vec3 mid = vec3( iDrop.x + away.x * 1.6, max( y, 0.03 ), iDrop.z + away.y * 1.6 );
        float fly = smoothstep( 0.0, 0.6, y );
        mid.xz += ( vec2( sin( t * 2.1 + no ), cos( t * 1.7 + no ) ) * 0.22 + WIND * gustAt( iDrop.xz ) * t * 0.5 ) ;
        float sp = ( t * 3.3 + no ) * fly, ti = sin( t * 2.6 + no ) * 1.1 * fly;
        vec3 ax = vec3( cos( sp ) * cos( ti ), sin( ti ), sin( sp ) * cos( ti ) ), sd = vec3( - sin( sp ), 0.35 * fly, cos( sp ) );
        vec3 transformed = mid + ( ax * position.x + sd * position.y ) * step( - 1.6, y );`);
    s.fragmentShader = giveLeaf(s.fragmentShader);
  };
  m.customProgramCacheKey = () => 'emeem-needles';
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'needles'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false;
  group.add(mesh);
  return { mesh, at };
}

/**
 * For the upscaler: how far each needle came across the picture since the last frame. The same bend
 * worked out twice, for now and for then, so that a crown the wind has hold of stays sharp.
 */
const THEN = (POSE.slice(POSE.indexOf('/** Where the middle')) + CROWN.slice(CROWN.indexOf('vec3 crownAt')) + WIND_PARS.slice(WIND_PARS.indexOf('float gustAt')))
  .replace(/uTime/g, 'uTimeThen').replace(/uWind/g, 'uWindThen').replace(/\b(sway|crownAt|gustAt|turned)\b/g, '$1Then');
function swayMaterial(crown, { fragment, ...common }, past) {
  const f = THEN.indexOf('float gustAtThen');
  return new THREE.ShaderMaterial({
    name: 'motion of crowns', side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    uniforms: { ...FIELD, ...common, ...past, uCrown: { value: crown } },
    vertexShader: /* glsl */`
      uniform mat4 uNow; uniform mat4 uThen; uniform vec2 uShift; uniform float uTimeThen; uniform vec4 uWindThen;
      varying vec3 vNow; varying vec3 vThen;
      ${POSE}${CROWN}${THEN.slice(f)}${THEN.slice(0, f)}
      void main() {
        vec4 p = uNow * vec4( crownAt( position, 1.0 ), 1.0 ), q = uThen * vec4( crownAtThen( position, 1.0 ), 1.0 );
        vNow = p.xyw; vThen = q.xyw; p.xy += uShift * p.w; gl_Position = p;
      }`,
    fragmentShader: fragment,
  });
}

/* -------------------------------------------------- what stands where */

const FOREST = ['fir_a', 'fir_b', 'fir_a', 'pine_a', 'fir_c', 'fir_b', 'pine_c', 'fir_a', 'pine_b'];
const MOUNTAIN = ['fir_z', 'fir_b', 'pine_b', 'fir_y', 'pine_y', 'fir_c'];
const DRY = ['pine_b', 'pine_c', 'pine_a'];

/**
 * Makes a tree out of the place it stands on. The same place gives the same tree
 * every time, and asks nothing of the dice the world itself is built with.
 * @param {number} biome 0 forest, 1 mountain, 2 beach, 3 city
 * @param {number} h  the height its collider has; the tree is taller
 * @param {number} trunkR
 * @param {object} o  for put(): x, y, z, yaw, foot, tint, lean
 */
export function treeLook(biome, h, trunkR, o) {
  let k = (Math.imul(Math.round(o.x * 64), 73856093) ^ Math.imul(Math.round(o.z * 64), 19349663)) >>> 0;
  const dice = () => { k = (Math.imul(k ^ (k >>> 15), 2246822519) + 2654435769) >>> 0; return ((k ^ (k >>> 13)) >>> 0) / 4294967296; };
  const among = (a, b) => a + (b - a) * dice();
  dice();
  const list = [FOREST, MOUNTAIN, DRY, DRY][biome] || FOREST;
  o.crown = list[Math.floor(dice() * list.length)];
  o.trunk = dice() < 0.5 ? 1 : 0;
  if (biome === 0) {
    o.H = Math.min(28, 9 + 25 * trunkR) * among(0.92, 1.08);
    // A thin trunk is a young tree, and a young fir has not dropped its skirts yet.
    if (trunkR < 0.47 && dice() < 0.6) { o.crown = dice() < 0.5 ? 'fir_y' : 'fir_z'; o.H = among(10.5, 14); }
  } else o.H = h * (biome === 1 ? among(1.5, 1.95) : among(1.45, 1.85));
  o.pine = o.crown[0] === 'p';
  // Never so low that a branch hangs in front of the camera that follows you.
  const low = o.pine ? among(3.9, 6.4) : among(3.45, 5.0);
  o.base = Math.max(3.4, Math.min(low, o.H * 0.42));
  o.wide = Math.min(1.55, Math.max(0.72, (o.H - o.base) * 0.072)) * among(0.9, 1.12);
  o.bend = (biome === 2 ? among(0.9, 2.2) : among(0.05, 0.85)) * o.H / 22;
  o.bendDir = biome === 2 ? among(-0.5, 0.9) : dice() * 6.283;
  const t = o.tint;
  const warm = among(-0.07, 0.09);
  o.tint = [t[0] * (1 + warm), t[1], t[2] * (1 - warm)];
  return o;
}

/* ------------------------------------------------------------- shapes */

function decode(bin, l) {
  const p = new Int16Array(bin, l.p, l.v * 4);
  const n = new Int8Array(bin, l.n, l.v * 4);
  const pos = new Float32Array(l.v * 3);
  const leaf = new Uint8Array(l.v * 2);
  const k = l.ext / 32767;
  for (let i = 0; i < l.v; i++) {
    for (let c = 0; c < 3; c++) pos[i * 3 + c] = p[i * 4 + c] * k;
    leaf[i * 2] = p[i * 4 + 3] / 32767 * 255;
    leaf[i * 2 + 1] = n[i * 4 + 3] * 2;
  }
  return {
    position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(n, 4, true),
    uv: new THREE.BufferAttribute(new Uint16Array(bin, l.u, l.v * 2), 2, true), leaf: new THREE.BufferAttribute(leaf, 2, true),
    index: new THREE.BufferAttribute(new Uint16Array(bin, l.x, l.i), 1),
  };
}

/** For the day trees.bin does not arrive: a plain trunk, because what you can run into must be there to see. */
function pole(sides) {
  const g = new THREE.CylinderGeometry(0.05, 1, 1, sides, 4, true).translate(0, 0.5, 0);
  return { position: g.attributes.position, normal: g.attributes.normal, uv: g.attributes.uv, index: g.index, leaf: new THREE.BufferAttribute(new Uint8Array(g.attributes.position.count * 2).fill(255), 2, true) };
}

/**
 * @param {{tex:object, trees:?{json:object, bin:ArrayBuffer}}} assets
 * @param {THREE.Group} group  what it is all hung in
 */
export function createTrees(assets, group) {
  const tex = assets.tex;
  const J = assets.trees && assets.trees.json;
  const B = assets.trees && assets.trees.bin;
  const names = J ? Object.keys(J.trees) : [];
  const eye = { value: new THREE.Vector2() };
  const always = new THREE.Vector4(-2, -1, 1e5, 2e5);
  const bands = { near: new THREE.Vector4(-2, -1, 12, 15), mid: new THREE.Vector4(12, 15, 28, 33), far: new THREE.Vector4(28, 33, 1e5, 2e5) };
  const batches = [];

  /** Shares the shape's buffers; has its own list of trees. */
  function batch(shape, mat, cap, name, parent = group) {
    const g = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal', 'uv', 'leaf']) if (shape[k]) g.setAttribute(k, shape[k]);
    g.setIndex(shape.index);
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE, 1);
    buf.setUsage(THREE.DynamicDrawUsage);
    ['iAt', 'iSize', 'iBend', 'iTint'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
    g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    const b = { mesh, g, buf, cap, n: 0, kind: null };
    batches.push(b);
    return b;
  }
  const push = (b, v) => { if (b.n < b.cap) b.buf.array.set(v, b.n++ * STRIDE); };

  // Trunks, whole and broken, of two kinds and three levels.
  const bark = trunkMaterial(tex);
  const logs = [0, 1].map((i) => {
    const T = J && J.trunks[i ? 'b' : 'a'];
    const set = (key, l) => (T ? decode(B, T[key][l]) : pole(l ? 6 : 10));
    return ['lods', 'snag'].map((key) => [0, 1, 2].map((l) => {
      const b = batch(set(key, l), bark, [40, 90, 200][l], `trunk ${i}${key === 'snag' ? ' broken' : ''} ${l}`);
      b.mesh.receiveShadow = true;
      b.mesh.castShadow = l < 2;
      return b;
    }));
  });

  // Crowns.
  const shapes = names.map((n) => {
    const t = J.trees[n];
    const at = new THREE.Vector2(t.base, t.top);
    return { t, at, near: decode(B, t.lods[0]), mid: decode(B, t.lods[1]), cast: decode(B, t.cast) };
  });
  const crowns = shapes.map((s, i) => {
    const near = batch(s.near, crownMaterial(tex, s.at, eye, bands.near), 30, `crown ${names[i]} near`);
    const mid = batch(s.mid, crownMaterial(tex, s.at, eye, bands.mid), 60, `crown ${names[i]} mid`);
    // Draws nothing in the picture, and only its shadow in the shadow map: that one needs no small twigs.
    const cast = batch(s.cast, near.mesh.material, 60, `crown ${names[i]} shade`);
    cast.mesh.customDepthMaterial = shadeMaterial(tex, s.at);
    cast.mesh.castShadow = true;
    cast.shade = true;
    cast.mesh.onBeforeShadow = () => { cast.g.instanceCount = cast.n; };
    cast.mesh.onAfterShadow = () => { cast.g.instanceCount = 0; };
    return { near, mid, cast };
  });
  let far = null;
  let farMat = null;
  let card = null;
  const views = { at: [], shape: [], wide: [] };
  if (names.length) {
    for (const n of names) {
      const { far: f, half, tall, low, base } = J.trees[n];
      views.at.push(f.x, f.y, f.w, f.h, f.dx, f.dy, 0, 0);
      views.shape.push(half, tall - low, low, base);
      views.wide.push(...f.wide);
    }
    const g = new THREE.PlaneGeometry(2, 1, 1, 4).translate(0, 0.5, 0);
    card = { position: g.attributes.position, normal: g.attributes.normal, uv: g.attributes.uv, index: g.index };
    farMat = farMaterial(tex, views, eye, bands.far);
    far = cards(farMat, 420, group);
  }
  function cards(mat, cap, parent) {
    const b = batch(card, mat, cap, 'crowns far', parent);
    b.kind = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    b.kind.setUsage(THREE.DynamicDrawUsage);
    b.g.setAttribute('iKind', b.kind);
    return b;
  }

  /**
   * Adds a tree to a chunk's list.
   * @param {Array} items
   * @param {{x:number, y:number, z:number, yaw:number, H:number, wide?:number, foot:number, base?:number, crown?:string, trunk?:number,
   *   snag?:boolean, bend?:number, bendDir?:number, lean?:number, leanDir?:number, tint:number[], pine?:boolean}} o
   *   H height; wide metres of crown for each metre of the scan; foot radius of the trunk; base height of the lowest leaf
   */
  function put(items, o) {
    const bd = o.bendDir || 0;
    const ld = o.leanDir || 0;
    const ln = Math.tan(o.lean || 0);
    const v = new Float32Array([o.x, o.y, o.z, o.yaw, o.H, o.wide || 1, o.foot, o.snag ? 1e3 : o.base ?? 4, Math.cos(bd) * (o.bend || 0), Math.sin(bd) * (o.bend || 0), Math.sin(ld) * ln, -Math.cos(ld) * ln, o.tint[0], o.tint[1], o.tint[2], o.pine ? 1 : 0]);
    const c = o.snag ? -1 : names.indexOf(o.crown);
    const r = (c < 0 ? 1.2 : shapes[c].t.R * v[5]) + Math.abs(o.bend || 0) + ln * o.H;
    const it = { tree: v, x: o.x, z: o.z, r, c, log: o.sprout ? null : logs[o.trunk ? 1 : 0][o.snag ? 1 : 0], k: null, near: Math.max(1, SMALL / o.H) };
    items.push(it);
    return it;
  }

  /**
   * Young firs that have come up round the foot of an old tree. They are leaves and no more: you
   * brush through them, as through the ferns. That is why they keep close to a trunk you go round
   * anyway, and never stand in the open where somebody could take one for a thing to dodge.
   * @param {object} o  the old tree, as put() had it
   * @param {number} half  how far its collider reaches
   * @param {(x:number, z:number, r:number) => void} each  told about every one of them
   */
  function young(items, o, half, each) {
    const a = names.filter((n) => J.trees[n].young && n[0] === 'f');
    if (!a.length) return;
    let k = (Math.imul(Math.round(o.x * 32), 83492791) ^ Math.imul(Math.round(o.z * 32), 73856093)) >>> 0;
    const dice = () => { k = (Math.imul(k ^ (k >>> 15), 2246822519) + 2654435769) >>> 0; return ((k ^ (k >>> 13)) >>> 0) / 4294967296; };
    dice();
    const n = Math.floor(dice() * 3.9);
    let th = dice() * 6.283;
    for (let i = 0; i < n; i++) {
      th += 0.9 + dice() * 1.9;
      const H = 0.55 + dice() * dice() * 1.9;
      const r = half + 0.14 + H * 0.24 + dice() * 0.6;
      const x = o.x + Math.cos(th) * r;
      const z = o.z + Math.sin(th) * r;
      const b = 0.62 + dice() * 0.3;
      put(items, { sprout: true, x, y: o.y + 0.03, z, yaw: dice() * 6.283, H, base: -0.02, wide: H * (0.24 + dice() * 0.08), foot: 0.02, crown: a[Math.floor(dice() * a.length)], bend: 0.05 * H, bendDir: th, lean: 0.10, leanDir: th + 1.57, tint: [b * 0.92, b, b * 0.86] });
      each(x, z, H * 0.3);
    }
  }

  /* Needles. Now and then one lets go of a bough overhead and turns down to the ground. */
  const FALL = BUILD.lean || !names.length ? 0 : 30;
  const drops = FALL ? needles(FALL, group) : null;
  const from = new Float32Array(FALL * 2).fill(NaN);      // where the tree of each stands, if it has one
  /** Each needle keeps its tree for as long as that is near: a falling thing may not change places. */
  function shed(px, pz) {
    const a = drops.at.array;
    let k = 0;
    for (let i = 0; i < FALL; i++) {
      const dx = from[i * 2] - px;
      const dz = from[i * 2 + 1] - pz;
      if (dx * dx + dz * dz < 576 && dz < 6) continue;       // false for NaN
      let found = false;
      for (let tries = 0; tries < crowns.length && !found; tries++) {
        const b = crowns[(k + i * 5) % crowns.length].near; k++;
        if (!b.n) continue;
        const j = (i * 7) % b.n * STRIDE;
        const v = b.buf.array;
        if (v[j + 4] < SMALL) continue;
        found = true;
        from[i * 2] = v[j];
        from[i * 2 + 1] = v[j + 2];
        const th = i * 2.399963;
        const r = (0.35 + 0.65 * ((i * 0.618034) % 1)) * 2.7 * v[j + 5];
        a[i * 4] = v[j] + Math.cos(th) * r; a[i * 4 + 1] = v[j + 7] + 0.3 + ((i * 0.37) % 1) * 2.2; a[i * 4 + 2] = v[j + 2] + Math.sin(th) * r; a[i * 4 + 3] = (i * 0.618034) % 1;
      }
      if (!found) { from[i * 2] = NaN; a[i * 4 + 1] = -50; }
      drops.at.needsUpdate = true;
    }
    drops.mesh.visible = true;
  }

  let camZ = 0;
  const REACH = 2.9;     // the lists are made anew every two and a half metres; until then these are right
  let castFar = 26;      // further out at studio, where the sun's shadows go on for longer: small ones less far
  let hereX = 0;
  function begin(view, px, pz) {
    hereX = px;
    for (let i = 0; i < batches.length; i++) batches[i].n = 0;
    camZ = pz + 5.4;
    castFar = view.cast || 26;
    const n = view.near * 0.72 + 5;
    bands.near.set(-2, -1, n - 3, n);
    bands.mid.set(n - 3, n, n * 1.9 - 2, n * 1.9 + 3);
    bands.far.set(n * 1.9 - 2, n * 1.9 + 3, 1e5, 2e5);
  }
  /** One tree that is in the picture, or near enough behind it to throw its shadow in. */
  function see(it, px, pz, hidden = false) {
    const dx = it.x - px;
    const dz = it.z - camZ;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (it.log && !(hidden && d > 30)) push(it.log[d < bands.near.w + 3 ? 0 : d < bands.mid.w + 3 ? 1 : 2], it.tree);
    if (it.c < 0) return;
    const C = crowns[it.c];
    const s = it.near;
    if (hidden) { if (d < 26 || d * s < castFar) push(C.cast, it.tree); return; }
    if ((d - REACH) * s < bands.near.w) push(C.near, it.tree);
    if ((d + REACH) * s > bands.mid.x && (d - REACH) * s < bands.mid.w) push(C.mid, it.tree);
    if ((d + REACH) * s > bands.far.x && far.n < far.cap) { far.kind.array[far.n] = it.c; push(far, it.tree); }
    if (d < 26 || d * s < castFar) push(C.cast, it.tree);
  }
  function done() {
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i];
      b.mesh.visible = b.n > 0;
      b.g.instanceCount = b.shade ? 0 : b.n;
      if (!b.n) continue;
      b.buf.clearUpdateRanges();
      b.buf.addUpdateRange(0, b.n * STRIDE);
      b.buf.needsUpdate = true;
      if (b.kind) { b.kind.clearUpdateRanges(); b.kind.addUpdateRange(0, b.n); b.kind.needsUpdate = true; }
    }
    if (drops) shed(hereX, camZ - 5.4);
  }
  /** Every frame: where the camera stands, for the change from one level to the next. */
  function at(x, z) { eye.value.set(x, z + 5.4); }

  /**
   * A stand of trees that never changes, for somewhere that is not made of chunks.
   * @param {Array} items  filled with put(); one with `fine` set gets the crown that is made to be stood under
   * @param {THREE.Group} parent
   */
  function stand(items, parent) {
    const mine = [];
    const open = (key, make) => { let b = mine.find((e) => e.key === key); if (!b) { b = { key, b: make() }; mine.push(b); batches.splice(batches.indexOf(b.b), 1); } return b.b; };
    for (const it of items) {
      const i = logs.findIndex((l) => l.includes(it.log));
      const T = J && J.trunks[i ? 'b' : 'a'];
      push(open(`t${i}`, () => { const b = batch(T ? decode(B, T.lods[2]) : pole(6), bark, items.length, 'trunks standing', parent); b.mesh.receiveShadow = true; return b; }), it.tree);
      if (it.c >= 0) push(open(`c${it.c}${it.fine ? 'n' : ''}`, () => batch(it.fine ? shapes[it.c].near : shapes[it.c].mid, crownMaterial(tex, shapes[it.c].at, eye, always), items.length, 'crowns standing', parent)), it.tree);
    }
    for (const { b } of mine) { b.g.instanceCount = b.n; b.mesh.visible = b.n > 0; b.buf.setUsage(THREE.StaticDrawUsage); }
    return mine.map((e) => e.b.mesh);
  }

  /** Doubles of the near crowns for motion.js, and a word when it has drawn them. */
  const past = { uTimeThen: { value: 0 }, uWindThen: { value: new THREE.Vector4() } };
  group.userData.sway = {
    make: (common) => crowns.map((c, i) => ({ of: c.near.mesh, twin: new THREE.Mesh(c.near.g, swayMaterial(shapes[i].at, common, past)) })),
    drawn() { past.uTimeThen.value = FIELD.uTime.value; past.uWindThen.value.copy(MATTER.uWind.value); },
  };

  return { put, young, begin, see, done, at, stand, eye, field: FIELD, names, bands, batches, crowns, far, logs, info: J ? J.trees : {} };
}
