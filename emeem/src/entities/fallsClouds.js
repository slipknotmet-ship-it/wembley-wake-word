import * as THREE from 'three';
import { SKY } from '../engine/atmosphere.js';
import { MATTER, WIND_DIR } from '../engine/matter.js';
import { MIST as FOOT, LIP as EDGE } from '../world/brim.js';

/**
 * entities/fallsClouds.js - what you see instead of what is next.
 *
 * A bank of cumulus and mist stands behind the edge of the first lake, and hides the whole
 * country beyond it. Three things, and one draw for each:
 *
 *   core   a solid slope of cloud, from the edge up and back. Nothing is ever seen through it,
 *          and it is the only part that says how far away it is: whatever reads the depth of
 *          the picture (shade in corners, the sharpener, the haze) finds cloud there.
 *   heaps  pictures of real volumes of cloud (tools/bake-clouds.py), some forty metres high and
 *          far back, some no taller than a house and right at the edge. They always face the same
 *          way, because in this game so do you: so they may be pictures, and nobody can see it.
 *   mist   what the wind takes off the top of the fall: it creeps out over the water toward you,
 *          and goes up in front of the heaps where the water goes over.
 *
 * A picture of a cloud holds no light, only how the cloud answers it. So the same six serve
 * for noon, dusk, rain and the moon, and for either side they are turned to.
 */

/** Of the two sizes of page, in the larger one's dots: x, y, width, height. The list in tools/bake-clouds.py. */
const PAGE = [2048, 1024];
const PIECES = [[0, 0, 704, 560], [704, 0, 704, 560], [1408, 0, 640, 560], [0, 560, 832, 464], [832, 560, 704, 464], [1536, 560, 512, 464]];
const WISP = 5;
/** What is cloud on each of them, inside nine straight cuts: nobody should pay for the empty sky in the corners. From the same tool. */
const OUTLINE = [
  [0.991, 0.0, 0.991, 0.493, 0.761, 0.892, 0.686, 0.945, 0.659, 0.95, 0.463, 0.915, 0.256, 0.77, 0.0, 0.326, 0.0, 0.0],
  [0.982, 0.0, 0.982, 0.289, 0.85, 0.517, 0.402, 0.831, 0.233, 0.861, 0.199, 0.855, 0.145, 0.817, 0.01, 0.582, 0.01, 0.0],
  [0.993, 0.0, 0.993, 0.564, 0.83, 0.847, 0.732, 0.915, 0.595, 0.939, 0.513, 0.925, 0.244, 0.736, 0.018, 0.344, 0.018, 0.0],
  [1.0, 0.0, 1.0, 0.428, 0.914, 0.576, 0.602, 0.795, 0.448, 0.822, 0.433, 0.819, 0.067, 0.563, 0.005, 0.456, 0.005, 0.0],
  [0.99, 0.0, 0.99, 0.559, 0.911, 0.697, 0.785, 0.785, 0.722, 0.796, 0.279, 0.718, 0.107, 0.598, 0.017, 0.442, 0.017, 0.0],
  [0.982, 0.052, 0.982, 0.465, 0.883, 0.637, 0.52, 0.891, 0.278, 0.934, 0.25, 0.929, 0.091, 0.817, 0.032, 0.715, 0.032, 0.052],
];
const CUTS = 9;
/** The bank comes round on itself after so many metres, so it is as wide as whoever walks along it. */
const ROUND = 800;
/** How far to either side there is mist: further off it is too thin to be seen. */
const REACH = 64;

const LIP = /* glsl */`${EDGE}// How high the solid slope stands, so many metres past the edge. What stands on it fades into it.
// It has no corner anywhere, for a corner has shade in it, and gets steeper all the way, so that from no eye is there
// a crest with more of it behind: that was a line across the cloud. Behind the last heap it bends up, for as
// far as anybody could look between two.
float coreAt( float d ) { float e = max( d, 0.0 ), u = e * e / ( e + 3.0 ), w = max( d - 56.0, 0.0 ); return 0.34 + min( d, 0.0 ) * 0.24 + u * ( 0.22 + u * 0.002 ) + w * w * 0.06; }
`;

/**
 * Haze. Everything else goes over into the photograph of the sky, and with it whatever hills are in that: seen
 * through a cloud they are the one thing that must not be there. So the cloud only takes the colour of the air.
 */
const HAZE = /* glsl */`
	float fogDist = length( vFogDir );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, uAir, 0.50 * smoothstep( 34.0, 190.0, fogDist ) );
	// Lighter toward the sun, which stands high behind your left shoulder.
	gl_FragColor.rgb *= 0.955 + 0.06 * clamp( 0.5 + ( vFogDir.y * 1.1 - vFogDir.x * 0.6 ) / fogDist, 0.0, 1.0 );
`;

const LIGHT = /* glsl */`
uniform vec3 uDeep; uniform vec3 uShade; uniform vec3 uLit; uniform vec3 uFoot; uniform vec3 uAir; uniform float uT;
// What hangs right over the water is spray, and bright; what is higher up stands in the shade of all that is above it.
vec3 footAt( float y ) { return mix( uFoot, mix( uShade, uDeep, 0.16 ), smoothstep( 0.2, 3.4, y ) ); }
vec3 cloudLit( float sky, float sun ) { return mix( mix( uDeep, uShade, sky ), uLit, sun ); }
`;

const HEAP_V = /* glsl */`
attribute vec4 aAt; attribute vec4 aLook; attribute vec4 aBox; attribute vec4 aMore;
varying vec2 vUv; varying vec4 vBox; varying vec3 vP; varying vec4 vLook; varying vec4 vKeep;
uniform float uT; uniform vec2 uWay; uniform vec2 uFar; uniform vec2 uOutline[ 54 ];
#include <fog_pars_vertex>
${LIP}
void main() {
	vec2 c = uOutline[ int( aLook.w * 9.0 + position.x + 0.5 ) ];
	if ( aLook.z > 0.5 ) c.x = 1.0 - c.x;
	float seed = aAt.w, kind = aMore.w, x = aAt.x, y = aAt.z, far = cameraPosition.z - lipAt( cameraPosition.x );
	float w = aLook.x, h = aLook.y, d = aAt.y, life = 1.0;
	if ( kind < 0.5 ) {
		// Slowly out and back again: it is alive, and it does not go anywhere.
		x += sin( uT * 0.031 + seed * 40.0 ) * 0.03 * w; h *= 1.0 + 0.05 * sin( uT * 0.047 + seed * 71.0 );
		x += floor( ( cameraPosition.x - x ) / ${ROUND.toFixed(1)} + 0.5 ) * ${ROUND.toFixed(1)};
	} else {
		float age = fract( seed + uT * aMore.z );
		x += uT * uWay.x * ( kind < 1.5 ? 1.5 : 0.5 );
		x += floor( ( cameraPosition.x - x ) / ${(REACH * 2).toFixed(1)} + 0.5 ) * ${(REACH * 2).toFixed(1)};
		life = smoothstep( 0.0, 0.3, age ) * smoothstep( 1.0, 0.45, age ) * smoothstep( ${REACH.toFixed(1)}, ${(REACH * 0.55).toFixed(1)}, abs( x - cameraPosition.x ) );
		// Out over the water, thinning; or up, and back over the edge with the wind.
		if ( kind < 1.5 ) { d += age * 9.0 * ( 1.0 - aMore.z * 4.0 ); w *= 0.8 + 0.5 * age; }
		else { y += age * ( 1.0 + h * 0.35 ); d -= age * 1.4; w *= 0.7 + 0.6 * age; h *= 0.6 + 0.7 * age; }
	}
	vec3 p = vec3( x + ( c.x - 0.5 ) * w, y + c.y * h, lipAt( x ) + d );
	vec4 mvPosition = viewMatrix * vec4( p.x, p.y + modelMatrix[3].y, p.z, 1.0 );
	float off = - mvPosition.z;
	// Those far back are behind others by the time you are close, and all of them together would be paid for.
	float keep = life * smoothstep( aMore.x, aMore.x * 1.7 + 0.01, far ) * smoothstep( 1.5, kind < 0.5 ? 7.0 : 5.0, off );
	float come = smoothstep( uFar.y + 50.0, uFar.y - 16.0, far );      // out of the haze, like all the rest of the country
	vUv = vec2( mix( c.x, 1.0 - c.x, aLook.z ), c.y ); vBox = aBox; vP = p; vLook = vec4( aLook.z, kind, seed, aMore.y ); vKeep = vec4( keep, kind < 0.5 ? smoothstep( 46.0, 8.0, off ) : 1.0, w, come );
	gl_Position = keep > 0.003 ? projectionMatrix * mvPosition : vec4( 0.0, 0.0, 2.0, 1.0 );
	#include <fog_vertex>
}`;

const HEAP_F = /* glsl */`
varying vec2 vUv; varying vec4 vBox; varying vec3 vP; varying vec4 vLook; varying vec4 vKeep;
uniform sampler2D tCloud; uniform sampler2D tNoise; uniform vec4 uMatter; uniform vec3 uHero; uniform vec2 uWay;
#include <fog_pars_fragment>
${LIGHT}
${LIP}
vec4 pieceAt( vec2 p, float soft ) { return texture2D( tCloud, vBox.xy + clamp( p, 0.005, 0.995 ) * vBox.zw, soft ); }
void main() {
	float kind = vLook.y, seed = vLook.z, mist = step( 0.5, kind );
	// It boils: a big slow turning over and a small quicker one, both running before the wind.
	vec2 at = vP.xy * 0.020 + seed * 7.0;
	vec4 n = texture2D( tNoise, at - vec2( uWay.x * 0.0035, 0.0060 ) * uT );
	vec4 m = texture2D( tNoise, at * 3.7 - vec2( uWay.x * 0.012, 0.016 ) * uT );
	// The nearer, the more of it: the smallest billows on the page are round, and drawn large they would be a row of rings.
	vec2 bend = ( n.rg - 0.5 ) * 2.0 + ( m.rg - 0.5 ) * ( 0.55 + 0.45 * vKeep.y );
	vec4 o = vec4( 0.5 );
	if ( vKeep.y > 0.05 ) { o = textureLod( tNoise, at * 11.0 + n.rg * 0.3 - vec2( uWay.x * 0.02, 0.03 ) * uT, 2.0 ); bend += vKeep.y * ( o.rg - 0.5 ) * 0.24; }
	vec2 rim = smoothstep( 0.0, 0.10, min( vUv, 1.0 - vUv ) );
	vec2 q = vUv + bend * rim.x * rim.y * mix( 0.9 / vKeep.z + 0.018, 0.05, mist );
	// Close to, a cloud has no outline any more.
	vec4 c = pieceAt( q, vKeep.y * mix( 1.6, 1.0, mist ) );
	float high = vP.y - max( coreAt( lipAt( vP.x ) - vP.z ), 0.20 );
	float a;
	if ( mist < 0.5 ) {
		// So near that one dot of the page is as large as a hand, its outline is worked out afresh: a softer one, and bitten by the noise.
		if ( vKeep.y > 0.05 ) c.a = mix( c.a, textureLod( tCloud, vBox.xy + clamp( q, 0.01, 0.99 ) * vBox.zw, 2.0 + 2.6 * vKeep.y * vKeep.y ).a + ( o.b + o.a - 1.0 ) * 0.16, min( 1.0, vKeep.y * 1.4 ) );
		a = smoothstep( 0.05 + 0.20 * m.a, 0.80, c.a );
	}
	else a = min( 1.0, c.a * ( 0.4 + 1.1 * n.b ) ) * vLook.w * vKeep.w;
	// It has no foot to stand on: down there it runs out into the mist, in tongues.
	float foot = smoothstep( 0.0, vLook.w, high + ( n.b - 0.45 ) * vLook.w * 0.9 );
	a *= mist < 0.5 ? foot * vKeep.x : smoothstep( 0.30, 1.5, vP.y + 0.5 * ( n.b - 0.5 ) ) * vKeep.x;
	// And it leaves room round whoever swims in it.
	if ( mist > 0.5 ) { vec3 o = ( vP - uHero ) * vec3( 0.5, 0.6, 0.9 ); a *= 0.25 + 0.75 * smoothstep( 0.7, 2.6, length( o ) ); }
	if ( a < 0.004 ) discard;
	// Close to, the page has run out of dots: what is finer than that comes out of the noise.
	float fine = vKeep.y * ( 0.25 * ( m.g - m.r ) + n.g - n.r );
	float sun = mix( c.r, c.g, vLook.x ) + ( mist < 0.5 ? 0.20 * fine : 0.0 ), sky = c.b + 0.10 * fine;
	vec3 col;
	if ( mist < 0.5 ) {
		// One throws its shade on the next: what is low down stands in it, and here and there a whole heap does.
		float shaded = mix( 0.48, 1.0, smoothstep( 0.02, 0.50, vUv.y + ( n.b - 0.5 ) * 0.5 ) ) * ( 0.76 + 0.24 * smoothstep( 0.2, 0.5, fract( seed * 17.0 ) ) );
		col = cloudLit( sky * 1.15, smoothstep( 0.10, 1.0, sun ) * shaded );
		// Thin at the edge, where the light comes round and through.
		col += ( uLit - col ) * 0.50 * ( 1.0 - smoothstep( 0.40, 1.0, c.a ) );
		col = mix( footAt( vP.y ), col, 0.35 + 0.65 * smoothstep( 0.0, vLook.w * 1.5, high ) );
	} else col = mix( footAt( vP.y ), uLit, 0.35 + 0.65 * smoothstep( 0.1, 0.8, c.a ) );
	gl_FragColor = vec4( col, a );
	${HAZE}
	// (In the water only the low ones, and they thin out upward: where they stopped, the lake had a torn edge at your feet.)
	if ( uMirrored > 0.5 ) gl_FragColor.a *= vKeep.w * ( 1.0 - smoothstep( 0.06, 0.34, normalize( vP - cameraPosition ).y ) );
	else if ( vKeep.w < 0.998 ) gl_FragColor.rgb = mix( skyAt( vFogDir / fogDist, 1.0 ), gl_FragColor.rgb, vKeep.w );
}`;

const CORE_V = /* glsl */`
varying vec3 vP; varying float vD;
#include <fog_pars_vertex>
${LIP}
void main() {
	// Along with you in steps of ten metres, so that its corners stay where they are.
	float x = position.x + floor( cameraPosition.x / 10.0 + 0.5 ) * 10.0, d = position.y;
	vec3 p = vec3( x, coreAt( d ), lipAt( x ) - d );
	vP = p; vD = d;
	vec4 mvPosition = viewMatrix * vec4( p.x, p.y + modelMatrix[3].y, p.z, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>
}`;

const CORE_F = /* glsl */`
varying vec3 vP; varying float vD;
uniform sampler2D tNoise; uniform vec2 uWay; uniform vec2 uFar;
#include <fog_pars_fragment>
${LIGHT}
void main() {
	// Seen between the heaps it is more of them, further in: its billows stand upright, forty metres back,
	// whatever way the slope lies, and nothing of them depends on where on the slope this is. Painted on the slope itself they were furrows in a field of snow.
	vec3 v = normalize( vFogDir );
	vec2 at = ( vP.xy + v.xy / max( - v.z, 0.05 ) * ( vP.z + 358.0 ) ) * vec2( 0.021, 0.027 );
	vec4 n = textureLod( tNoise, at - vec2( uWay.x * 0.003, 0.005 ) * uT, 2.0 );
	vec4 m = textureLod( tNoise, at * 2.7 + ( n.rg - 0.5 ) * 0.10 - vec2( uWay.x * 0.010, 0.012 ) * uT, 2.0 );
	float s = ( n.g - n.r ) * 0.8 + ( m.g - m.r ) * 0.45;
	vec3 col = cloudLit( clamp( 0.25 + 0.55 * n.b + 0.5 * ( m.b - 0.5 ), 0.0, 1.0 ), clamp( 0.12 + s * 0.5, 0.0, 0.6 ) );
	gl_FragColor = vec4( mix( footAt( vP.y + n.b * 1.5 - 0.5 ), col, smoothstep( 0.0, 5.0, vP.y + n.b * 2.0 ) * 0.85 ), 1.0 );
	${HAZE}
	// Solid things have an edge. This one's is painted with the sky that is behind it, and so there is none.
	float gone = max( smoothstep( uFar.y - 16.0, uFar.y + 50.0, cameraPosition.z - vP.z - vD ), smoothstep( 17.0, 30.0, vP.y + ( n.b - 0.5 ) * 8.0 ) );
	if ( uMirrored > 0.5 ) gl_FragColor *= ( 1.0 - gone ) * ( 1.0 - smoothstep( 0.06, 0.34, normalize( vP - cameraPosition ).y ) );
	else if ( gone > 0.002 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, skyAt( vFogDir / fogDist, 0.0 ), gone );
}`;

const QUAD = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy * 2.0, 0.0, 1.0 ); }`;
/** The page is grey, with four pictures on it. Here they become the four colours of one. */
const SPLIT = /* glsl */`
varying vec2 vUv; uniform sampler2D tS;
float at( vec2 o ) { return texture2D( tS, o + clamp( vUv, 0.0005, 0.9995 ) * 0.5 ).r; }
void main() { gl_FragColor = vec4( at( vec2( 0.0, 0.5 ) ), at( vec2( 0.5 ) ), at( vec2( 0.0 ) ), at( vec2( 0.5, 0.0 ) ) ); }`;
/** What there is if the page never comes: heaps again, out of the noise everything else here is made of. */
const STANDIN = /* glsl */`
varying vec2 vUv; uniform sampler2D tN; uniform vec4 uBox[ 6 ];
void main() {
	vec4 o = vec4( 0.5, 0.5, 0.5, 0.0 );
	for ( int i = 0; i < 6; i ++ ) {
		vec4 b = uBox[ i ]; vec2 p = ( vUv - b.xy ) / b.zw;
		if ( p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0 ) continue;
		float k = float( i );
		vec4 n = textureLod( tN, p * vec2( 0.9, 0.7 ) + k * 0.37, 0.0 ), m = textureLod( tN, p * vec2( 2.9, 2.3 ) + k * 0.21, 0.0 );
		float side = 1.0 - pow( abs( p.x * 2.0 - 1.0 ), 2.2 );
		float e = i == 5 ? 0.9 - length( ( p - 0.5 ) * 2.3 ) + ( n.a - 0.5 ) * 0.9 + ( m.a - 0.5 ) * 0.5 : side * ( 0.52 + 0.55 * ( textureLod( tN, vec2( p.x * 0.55 + k * 0.3, 0.5 ), 0.0 ).b - 0.3 ) ) - p.y + ( n.a - 0.5 ) * 0.22 + ( m.a - 0.5 ) * 0.10;
		float s = clamp( 0.50 + ( n.g - n.r ) * 0.7 + ( m.g - m.r ) * 0.5, 0.0, 1.0 ), r = clamp( 0.50 + ( n.g + n.r - 1.0 ) * 0.7 + ( m.g + m.r - 1.0 ) * 0.5, 0.0, 1.0 );
		o = vec4( s, r, clamp( 0.45 + p.y * 0.4 + ( m.g - 0.5 ) * 0.4, 0.0, 1.0 ), smoothstep( 0.0, i == 5 ? 1.2 : 0.07, e ) * smoothstep( 0.0, 0.03, min( p.x, 1.0 - p.x ) ) );
	}
	gl_FragColor = o;
}`;

/** From light to what a screen shows of it. The curve the rest of the picture goes through (engine/renderer.js). */
function shown(out, r, g, b) {
  const f = (v) => { const x = Math.max(0, v) * 0.63; return Math.min(1, Math.pow((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 1 / 2.2)); };
  return out.set(f(r), f(g), f(b));
}

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {{page:THREE.Texture|null, lean:boolean}} o
 */
export function createCloudBank(renderer, { page, lean }) {
  const group = new THREE.Group();
  group.name = 'falls-cloud';
  group.visible = false;
  const boxes = PIECES.map(([x, y, w, h]) => new THREE.Vector4(x / PAGE[0], 1 - (y + h) / PAGE[1], w / PAGE[0], h / PAGE[1]));
  let seed = 4242;
  const rnd = () => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return seed / 2147483647; };

  /* ------------------------------------------------------------- the picture */
  const sheet = new THREE.WebGLRenderTarget(lean ? 1024 : PAGE[0], lean ? 512 : PAGE[1], { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  sheet.texture.anisotropy = 1;
  const scene = new THREE.Scene(), cam = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
  quad.frustumCulled = false;
  scene.add(quad);
  const flat = (name, fragmentShader, uniforms) => new THREE.ShaderMaterial({ name, vertexShader: QUAD, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const came = !!(page && page.image && page.image.width > 16);
  {
    const was = renderer.getRenderTarget(), auto = renderer.autoClear, tone = renderer.toneMapping;
    quad.material = came ? flat('cloud-split', SPLIT, { tS: { value: page } }) : flat('cloud-standin', STANDIN, { tN: MATTER.tNoise, uBox: { value: boxes } });
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(sheet);
    renderer.render(scene, cam);
    renderer.setRenderTarget(was);
    renderer.autoClear = auto; renderer.toneMapping = tone;
    quad.material.dispose(); quad.geometry.dispose();
    if (page) page.dispose();          // four times as big as it has to be, and nobody asks for it again
  }

  /* --------------------------------------------------------- where they stand */
  const U = {
    uT: { value: 0 }, uHero: { value: new THREE.Vector3() }, uWay: { value: WIND_DIR },
    uDeep: { value: new THREE.Vector3(0.44, 0.52, 0.64) }, uShade: { value: new THREE.Vector3(0.66, 0.73, 0.82) }, uLit: { value: new THREE.Vector3(0.98, 0.96, 0.93) }, uFoot: FOOT, uAir: { value: new THREE.Vector3(0.74, 0.79, 0.86) },
    uFar: { value: new THREE.Vector2(30, 112) }, uOutline: { value: OUTLINE.flatMap((o) => Array.from({ length: CUTS }, (_, i) => new THREE.Vector2(o[i * 2], o[i * 2 + 1]))) },
  };
  const list = [];
  /** A row of them: how far past the edge, how wide, how far apart; gone once you are so near; how high its foot runs out. */
  const row = (d0, d1, w0, w1, pitch, kinds, tall, gone, foot, x1 = ROUND / 2) => {
    const n = Math.round((x1 * 2) / pitch);
    let last = -1;
    for (let i = 0; i < n; i++) {
      let k = kinds[Math.floor(rnd() * kinds.length)];
      if (k === last) k = kinds[(kinds.indexOf(k) + 1) % kinds.length];      // never the same one twice running
      last = k;
      const w = w0 + (w1 - w0) * rnd(), d = d0 + (d1 - d0) * rnd(), box = PIECES[k];
      const h = (w * box[3]) / box[2] * (tall[0] + (tall[1] - tall[0]) * rnd());
      const u = (d * d) / (d + 3), base = 0.34 + u * (0.22 + u * 0.002);      // coreAt()
      list.push({ at: [-x1 + (i + 0.5 + (rnd() - 0.5) * 0.5) * pitch, -d, base - 1 - rnd() * 0.06 * h, rnd()], look: [w, h, rnd() < 0.5 ? 1 : 0, k], box: k, more: [gone, foot, 0, 0] });
    }
  };
  // No denser on a small phone than the bank before this one was to draw.
  row(44, 54, 50, 88, lean ? 50 : 30, [0, 1, 2], [0.62, 1.10], 0, 7);
  row(26, 40, 30, 60, lean ? 44 : 28, [0, 1, 2, 3], [0.60, 1.10], 0, 5);
  row(10, 19, 20, 44, lean ? 25 : 18.5, [3, 4, 0, 2], [0.60, 1.05], 0, 4);
  row(0.8, 4.5, 9, 24, lean ? 15 : 10, [3, 4, 0], [0.55, 1.1], 0, 2.4);
  // far to near, or the soft edges would be laid over what they are in front of
  list.sort((a, b) => a.at[1] - b.at[1]);
  const mist = [];
  const puffs = (n, make) => { for (let i = 0; i < n; i++) mist.push({ box: WISP, ...make(i, n) }); };
  // Thrown up where the water goes over, all along the edge: nobody sees where that is.
  puffs(lean ? 14 : 34, (i, n) => { const w = 7 + rnd() * 6; return { at: [((i + rnd()) / n * 2 - 1) * REACH, 0.5 - rnd() * 1.0, -0.8, rnd()], look: [w, 2.6 + rnd() * rnd() * 4.5, rnd() < 0.5 ? 1 : 0, WISP], more: [0, 1, 0.09 + rnd() * 0.07, 2] }; });
  puffs(lean ? 8 : 12, (i, n) => { const w = 12 + rnd() * 14; return { at: [((i + rnd()) / n * 2 - 1) * REACH, -1 + rnd() * 6, -0.5 - rnd() * 0.5, rnd()], look: [w, 2.6 + rnd() * 2.6, rnd() < 0.5 ? 1 : 0, WISP], more: [0, 0.85, 0.035 + rnd() * 0.03, 1] }; });
  // And great thin veils of it right at the edge, which you go through.
  puffs(lean ? 0 : 6, (i, n) => { const w = 18 + rnd() * 14; return { at: [((i + rnd()) / n * 2 - 1) * REACH, -6 + rnd() * 9, -1 + rnd() * 2, rnd()], look: [w, 7 + rnd() * 5, rnd() < 0.5 ? 1 : 0, WISP], more: [0, 0.60, 0.05 + rnd() * 0.03, 1] }; });
  mist.sort((a, b) => a.at[1] - b.at[1]);

  // A fan of nine corners, and which nine they are depends on the piece.
  const fan = new THREE.Float32BufferAttribute(Array.from({ length: CUTS * 3 }, (_, i) => (i % 3 ? 0 : i / 3)), 3);
  const turns = Array.from({ length: CUTS - 2 }, (_, i) => [0, i + 1, i + 2]).flat();
  const many = (items) => {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(turns);
    g.setAttribute('position', fan);
    const put = (name, get) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap(get)), 4));
    put('aAt', (o) => o.at);
    put('aLook', (o) => o.look);
    put('aBox', (o) => boxes[o.box].toArray());
    put('aMore', (o) => o.more);
    g.instanceCount = items.length;
    return g;
  };
  const mesh = (name, order, g, m) => {
    const o = new THREE.Mesh(g, m);
    o.name = name; o.renderOrder = order; o.frustumCulled = false;
    group.add(o);
    return o;
  };
  const fog = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const soft = new THREE.ShaderMaterial({
    name: 'falls-cloud', uniforms: { ...fog(), ...SKY, ...U, tCloud: { value: sheet.texture } },
    vertexShader: HEAP_V, fragmentShader: HEAP_F, transparent: true, depthWrite: false, toneMapped: false, fog: true, side: THREE.DoubleSide,
  });
  mesh('falls-cloud-heaps', 6, many(list), soft);
  const veils = mesh('falls-cloud-mist', 7, many(mist), soft);
  veils.userData.noMirror = true;

  // Rows of it, so many metres past the edge, and columns close enough to follow the edge as it winds: what stands on
  // the slope reckons with its true height.
  const P = [], I = [], N = lean ? 140 : 210, STEPS = [-2.2, -1, -0.2, 0.3, 0.9, 1.6, 2.5, 3.6, 5, 7, 9.5, 13, 17, 23, 30, 38, 47, 56, 59, 62, 66, 71];
  for (const d of STEPS) for (let i = 0; i <= N; i++) P.push((i / N - 0.5) * (ROUND + 40), d, 0);
  for (let j = 0; j + 1 < STEPS.length; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
  const slope = new THREE.BufferGeometry();
  slope.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  slope.setIndex(I);
  mesh('falls-cloud-core', 2, slope, new THREE.ShaderMaterial({
    name: 'falls-cloud-core', uniforms: { ...fog(), ...SKY, ...U }, vertexShader: CORE_V, fragmentShader: CORE_F, toneMapped: false, fog: true, side: THREE.DoubleSide,
  }));

  /** What the hour and the weather make of it. L is engine/look.js's answer. */
  function light(L) {
    const a = L.sh[0], k = 0.2821, s = L.sunI;
    // Cloud is never as blue as the sky over it: half of what lights its shaded side has been in other cloud.
    const g = (a.x * 0.30 + a.y * 0.59 + a.z * 0.11) * k, m = 0.45;
    const r0 = (a.x * k * (1 - m) + g * m), g0 = (a.y * k * (1 - m) + g * m), b0 = (a.z * k * (1 - m) + g * m);
    const sun = s * 0.30;
    const by = (v, day, k0, k1, a, w) => {
      shown(v, r0 * k0 * 0.90 + L.sun.r * sun * k1, g0 * k0 * 1.07 + L.sun.g * sun * k1, b0 * k0 * 1.19 + L.sun.b * sun * k1);
      // That is how it is lit; and this is how dark the photograph of the sky behind it has been made for the
      // hour. Half way between them it is a cloud in that sky, and not one cut out and laid on it.
      // What stands in the shade takes less (w) of the colour of a low sun: at dusk it is mauve, and not one pink with the rest.
      const t = SKY.skyTint.value, q = SKY.skySat.value, e = SKY.skyGamma.value, y = day[0] * 0.299 + day[1] * 0.587 + day[2] * 0.114;
      const mid = t.x * 0.299 + t.y * 0.587 + t.z * 0.114, own = 1 - (1 - w) * Math.min(1, Math.max(0, t.x - t.z) * 3), half = (lit, d, tint) => Math.pow(lit, a) * Math.pow(Math.pow(Math.max(0, y + (d - y) * q), e) * (mid + (tint - mid) * own), 1 - a);
      v.set(half(v.x, day[0], t.x), half(v.y, day[1], t.y), half(v.z, day[2], t.z));
    };
    by(U.uDeep.value, [0.50, 0.57, 0.65], 0.48, 0.008, 0.5, 0);
    by(U.uShade.value, [0.72, 0.77, 0.82], 1.30, 0.03, 0.5, 0.2);
    by(U.uLit.value, [0.91, 0.89, 0.87], 1.7, 0.86, 0.68, 1);
    FOOT.value.lerpVectors(U.uShade.value, U.uLit.value, 0.62);
    U.uAir.value.set(L.haze.r, L.haze.g, L.haze.b).clampScalar(0, 1);
    U.uAir.value.set(Math.sqrt(U.uAir.value.x), Math.sqrt(U.uAir.value.y), Math.sqrt(U.uAir.value.z)).lerp(FOOT.value, 0.5);
    U.uFar.value.set(L.near, L.far);
  }

  return {
    group, light, real: came, uT: U.uT,
    /** Every frame that it is there. */
    run(dt, hero, L) {
      U.uT.value = (U.uT.value + dt) % 3600;
      U.uHero.value.set(hero.x, hero.y - group.position.y + 0.4, hero.z);
      if (L) light(L);
    },
  };
}
