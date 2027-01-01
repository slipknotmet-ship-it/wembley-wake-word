import * as THREE from 'three';
import { FIELD } from './ground.js';
import { giveMatter, giveLeaf, grain, WIND_PARS, BUILD } from '../engine/matter.js';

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
  { float di = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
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
        if ( diffuseColor.a < ${(cut - 0.2).toFixed(2)} + 0.4 * fn ) discard; diffuseColor.a = 1.0; }
    #else
      diffuseColor.a = clamp( ( diffuseColor.a - ${(cut - 0.24).toFixed(2)} ) * 1.9, 0.0, 1.0 ) * vLevel.x * ( 1.0 - vLevel.y );
      if ( diffuseColor.a < 0.1 ) discard;
    #endif
  #endif
`;
const WEATHER = /* glsl */`
  diffuseColor.rgb *= mix( 1.0, 0.62, uWet );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), uSnow * smoothstep( 0.0, 0.8, normalize( vPN ).y ) * 0.9 );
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

function crownMaterial(tex, crown, eye, band) {
  const lean = BUILD.lean;
  const m = new THREE.MeshLambertMaterial({ map: tex.leavesD, normalMap: lean ? null : tex.leavesN, alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true });
  const own = { ...FIELD, uCrown: { value: crown }, uEye: eye, uBand: { value: band }, uTexels: { value: texels(tex.leavesD) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE}${LEVELS}${CROWN}varying float vSky;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = turned( normal );')
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = crownAt( position, 1.0 );
        vPW = transformed; vPN = objectNormal; vTint = iTint; vSky = leaf.x;
        if ( ! level() ) transformed = vec3( 0.0, -1e4, 0.0 );`);
    s.fragmentShader = giveLeaf(s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}varying vec2 vLevel; varying float vSky; uniform vec2 uTexels;`)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        ${COVER('0.14')}
        ${DITHER}
        diffuseColor.rgb *= vTint.rgb * vSky;
        ${WEATHER}`)
      .replace('#include <alphatest_fragment>', FRINGE(0.42))
      .replace('#include <normal_fragment_begin>', /* glsl */`
        vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;
        gThin = vSky;`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        #ifdef USE_NORMALMAP_TANGENTSPACE
        { vec4 q = texture2D( normalMap, vNormalMapUv );
          mat3 tb = getTangentFrame( - vViewPosition, normal, vNormalMapUv );
          normal = normalize( tb * vec3( ( q.xy * 2.0 - 1.0 ) * 0.75, 0.75 ) );
          gThin = q.b * smoothstep( 0.1, 0.75, vSky ); }
        #endif`));
  };
  m.customProgramCacheKey = () => 'emeem-tree-crown';
  return m;
}

/**
 * What a crown looks like to the sun: a little narrower than it is, with gaps in
 * it. A wood this dense shades its own floor completely, which is true and dull.
 */
function shadeMaterial(tex, crown) {
  const d = new THREE.MeshDepthMaterial({ map: tex.leavesD, alphaTest: 0.42, side: THREE.DoubleSide });
  const own = { ...FIELD, uCrown: { value: crown } };
  d.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${POSE}${CROWN}varying vec3 vTreeP;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = crownAt( position, 0.78 ); vTreeP = transformed;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTreeP;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nif ( sin( vTreeP.x * 1.7 + vTreeP.y * 1.1 ) + sin( vTreeP.z * 1.5 - vTreeP.y * 1.4 ) > 0.35 ) discard;');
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
        { float l = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) );
          // A pine sheds its grey bark further up, and is the colour of a fox underneath.
          vec3 fox = l * vec3( 2.1, 1.12, 0.62 ) + vec3( 0.035, 0.012, 0.0 );
          diffuseColor.rgb = mix( diffuseColor.rgb, fox, vTint.a * smoothstep( 1.8, 6.5, vLook.z + l * 9.0 - 1.0 ) * 0.85 );
          diffuseColor.rgb *= vTint.rgb * vLook.x * 1.25;
          // Moss climbs out of the ground, further where the bark is wet and cracked.
          float ms = ( 1.0 - smoothstep( 0.05, 0.95, vPW.y + l * 3.2 - 0.25 ) ) * smoothstep( -0.9, 0.5, normalize( vPN ).z * -0.6 + normalize( vPN ).x * 0.5 );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.075, 0.115, 0.022 ) * ( 0.55 + l * 5.0 ), ms * 0.75 * step( vTint.a, 1.5 ) );
        }
        diffuseColor.rgb *= mix( 0.38, 1.0, smoothstep( -0.05, 0.85, vPW.y ) );
        diffuseColor.rgb *= mix( 1.0, 0.62, uWet );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), uSnow * smoothstep( 0.5, 0.85, normalize( vPN ).y ) );`))
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${grain('vPW', 'vPN', '3.4', '0.9')}
        gRough = mix( gRough, gRough * 0.30 + 0.20, uWet * 0.6 );`);
  };
  m.customProgramCacheKey = () => 'emeem-tree-trunk';
  return m;
}

/** The far card: one crown, turned to face you, showing the two views nearest to the one you have. */
function farMaterial(tex, views, eye, band) {
  const m = new THREE.MeshLambertMaterial({ map: tex.farD, normalMap: BUILD.lean ? null : tex.farN, alphaTest: 0.34, side: THREE.DoubleSide, alphaToCoverage: true });
  const own = { ...FIELD, uView: { value: views.at }, uShape: { value: views.shape }, uWide: { value: views.wide }, uEye: eye, uBand: { value: band }, uTexels: { value: texels(tex.farD) } };
  const n = views.at.length / 4;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        ${POSE}${LEVELS}
        attribute float iKind;
        uniform vec4 uView[ ${n * 2} ]; uniform vec4 uShape[ ${n} ]; uniform float uWide[ ${n * 5} ];
        varying vec2 vOther; varying float vTurn; varying vec3 vRight; varying vec3 vTo;`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        int ik = int( iKind + 0.5 );
        vec2 to = normalize( cameraPosition.xz - iAt.xz + vec2( 1e-4, 0.0 ) );
        vec3 objectNormal = normalize( vec3( to.x + to.y * position.x * 0.9, 0.35, to.y - to.x * position.x * 0.9 ) );`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec4 shape = uShape[ ik ];                   // half its width, how tall the picture is, its lower edge, its lowest leaf
        int row = int( position.y * 4.0 + 0.5 );
        float wide = uWide[ ik * 5 + row ] * position.x;
        float up = position.y * shape.y + shape.z;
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
        ${COVER('0.16')}
        ${DITHER}
        diffuseColor.rgb *= vTint.rgb;
        ${WEATHER}`)
      .replace('#include <alphatest_fragment>', FRINGE(0.38))
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal; gThin = 0.5;')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        #ifdef USE_NORMALMAP_TANGENTSPACE
        { vec3 q = mix( texture2D( normalMap, vMapUv ).xyz, texture2D( normalMap, vOther ).xyz, vTurn );
          vec2 e = q.xy * 2.0 - 1.0;
          normal = normalize( vRight * e.x + ( viewMatrix * vec4( 0.0, e.y, 0.0, 0.0 ) ).xyz + vTo * sqrt( max( 0.05, 1.0 - dot( e, e ) ) ) );
          gThin = q.z; }
        #endif`));
  };
  m.customProgramCacheKey = () => 'emeem-tree-far';
  return m;
}

const texels = (t) => { const d = t && t.image; return new THREE.Vector2((d && d.width) || 1024, (d && d.height) || 1024); };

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

  let camZ = 0;
  const REACH = 2.9;     // the lists are made anew every two and a half metres; until then these are right
  let castFar = 26;
  function begin(view, px, pz) {
    for (let i = 0; i < batches.length; i++) batches[i].n = 0;
    camZ = pz + 5.4;
    const n = view.near * 0.72 + 5;
    bands.near.set(-2, -1, n - 3, n);
    bands.mid.set(n - 3, n, n * 1.9 - 2, n * 1.9 + 3);
    bands.far.set(n * 1.9 - 2, n * 1.9 + 3, 1e5, 2e5);
  }
  /** One tree that is in the picture, or near enough behind it to throw its shadow in. */
  function see(it, px, pz) {
    const dx = it.x - px;
    const dz = it.z - camZ;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (it.log) push(it.log[d < bands.near.w + 3 ? 0 : d < bands.mid.w + 3 ? 1 : 2], it.tree);
    if (it.c < 0) return;
    const C = crowns[it.c];
    const s = it.near;
    if ((d - REACH) * s < bands.near.w) push(C.near, it.tree);
    if ((d + REACH) * s > bands.mid.x && (d - REACH) * s < bands.mid.w) push(C.mid, it.tree);
    if ((d + REACH) * s > bands.far.x && far.n < far.cap) { far.kind.array[far.n] = it.c; push(far, it.tree); }
    if (d < castFar) push(C.cast, it.tree);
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
  }
  /** Every frame: where the camera stands, for the change from one level to the next. */
  function at(x, z) { eye.value.set(x, z + 5.4); }

  /**
   * A stand of trees that never changes, for somewhere that is not made of chunks.
   * @param {Array} items  filled with put()
   * @param {THREE.Group} parent
   */
  function stand(items, parent) {
    const mine = [];
    const open = (key, make) => { let b = mine.find((e) => e.key === key); if (!b) { b = { key, b: make() }; mine.push(b); batches.splice(batches.indexOf(b.b), 1); } return b.b; };
    for (const it of items) {
      const i = logs.findIndex((l) => l.includes(it.log));
      const T = J && J.trunks[i ? 'b' : 'a'];
      push(open(`t${i}`, () => { const b = batch(T ? decode(B, T.lods[2]) : pole(6), bark, items.length, 'trunks standing', parent); b.mesh.receiveShadow = true; return b; }), it.tree);
      if (it.c >= 0) push(open(`c${it.c}`, () => batch(shapes[it.c].mid, crownMaterial(tex, shapes[it.c].at, eye, always), items.length, 'crowns standing', parent)), it.tree);
    }
    for (const { b } of mine) { b.g.instanceCount = b.n; b.mesh.visible = b.n > 0; b.buf.setUsage(THREE.StaticDrawUsage); }
    return mine.map((e) => e.b.mesh);
  }

  return { put, young, begin, see, done, at, stand, names, bands, batches, crowns, far, logs, info: J ? J.trees : {} };
}
