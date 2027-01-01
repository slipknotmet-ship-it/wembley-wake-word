import * as THREE from 'three';
import { MATTER, giveLeaf, giveMatter, grain } from '../engine/matter.js';
import { createScanMaterial } from '../world/props.js';
import { FIELD } from '../world/ground.js';
import { load, loadImage, retry } from '../engine/assets.js';

/**
 * entities/gorge.js - the rock of the waterfall.
 *
 * It was worked out beforehand (tools/gorge/): the big forms by hand, everything
 * smaller out of scans of real cliffs, and on top of that what the sun, the sky and ten
 * thousand years of water do to such a place. What arrives here is a shape of
 * some thirty thousand points and four pictures of it, which no two metres share:
 *
 *   wall_d  its colour, with the moss and the stains
 *   wall_n  which way it faces, finer than the shape can say, and how deep in a crack it lies
 *   wall_w  where water runs (r), where moss grows (g), where it is loose stone (b)
 *   wall_l  how much sun (r) and sky (g) gets there, and how much light off the rock across the way (b)
 *
 * The sun stands still during the shot and in the same place at every hour, so its
 * shadows can be in a picture too, and have soft edges for nothing.
 *
 * NOBODY WAITS FOR IT. It is fetched once the first run has begun, and built a
 * piece at a time while the player is in the forest. Until it is there the gorge that
 * came with the game stands in its place (`old`).
 */

/** Toward the sun, as tools/gorge/ had it when it worked out the shadows. */
const SUN = [-0.5612, 0.6815, -0.4710];
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** The stones a hand's breadth away: three of its own, and moss and gravel, which the forest has already. */
const TILES = ['gorge/rock_a', 'gorge/rock_b', 'gorge/rock_c', 'ground/moss', 'ground/scree'];

/* ------------------------------------------------------------ the stone */

const PARS = /* glsl */`
varying vec3 vPW; varying vec3 vQ; varying vec3 vPN;
uniform float uTime; uniform float uWet; uniform float uSnow;
uniform mediump sampler2DArray tStone;
vec3 gBounce = vec3( 0.0 ); float gGlint = 0.0; vec3 gN; vec4 gAt; float gDamp;
// One look at a tile from the side that faces it most, and from a second side where two meet.
vec3 stoneAt( float layer, vec3 p, vec3 n, float size, inout vec3 tip ) {
	vec3 w = pow( abs( n ), vec3( 9.0 ) ); w /= w.x + w.y + w.z; p *= size;
	vec3 dx = dFdx( p ), dy = dFdy( p ); vec3 s = vec3( 0.0 );
#ifdef texture
	float fine = exp2( uMip ); dx *= fine; dy *= fine;		// a small picture that will be put together out of many
#endif
	w = max( w - 0.28, 0.0 ); w /= w.x + w.y + w.z;
	if ( w.x > 0.0 ) { vec3 a = textureGrad( tStone, vec3( p.zy, layer ), dx.zy, dy.zy ).rgb; s += a * w.x; tip += vec3( 0.0, a.g - 0.5, a.r - 0.5 ) * w.x; }
	if ( w.y > 0.0 ) { vec3 a = textureGrad( tStone, vec3( p.xz, layer ), dx.xz, dy.xz ).rgb; s += a * w.y; tip += vec3( a.r - 0.5, 0.0, a.g - 0.5 ) * w.y; }
	if ( w.z > 0.0 ) { vec3 a = textureGrad( tStone, vec3( p.xy, layer ), dx.xy, dy.xy ).rgb; s += a * w.z; tip += vec3( a.r - 0.5, a.g - 0.5, 0.0 ) * w.z; }
	return s;
}
/* The fall is the brightest thing down there after the sky, and it is fifteen metres wide: whatever is turned to it
   from nearby gets more from it than from the strip of blue overhead. */
float white( vec3 n ) {
	vec3 d = vec3( clamp( vQ.x, -6.0, 6.0 ), vQ.y + 5.0, -1.5 ) - vQ; float q = dot( d, d );
	return 1.3 + 2.6 * max( 0.0, 0.25 + 0.75 * dot( n, d ) * inversesqrt( q + 0.01 ) ) / ( 1.0 + q * 0.012 );
}
/* And anything wet has it for a mirror: a tall bright window, broken up by the grain of the stone. */
float window( vec3 n, float rough ) {
	vec3 v = normalize( vPW - cameraPosition ), r = reflect( v, n ); if ( r.z < 0.02 ) return 0.0;
	float t = ( -1.5 - vQ.z ) / r.z; vec3 h = vQ + r * t; float soft = 1.0 + rough * t * 1.5;
	float in1 = smoothstep( 7.5 + soft, 7.5 - soft, abs( h.x ) ) * smoothstep( 1.0 + soft, -soft, h.y ) * step( 0.0, t );
	return in1 * ( 0.045 + 0.95 * pow( 1.0 - max( 0.0, - dot( v, n ) ), 5.0 ) ) / ( 1.0 + rough * 3.0 );
}
`;

const PARS_LEAN = /* glsl */`
varying vec3 vPW; varying vec3 vQ; varying vec3 vPN;
uniform float uTime; uniform float uWet; uniform float uSnow; uniform sampler2D tOne;
vec3 gBounce = vec3( 0.0 ); float gGlint = 0.0; vec3 gN;
`;

/** Colour, and everything else that is known about the place while we are at it. */
const MAP = /* glsl */`
	{
		vec4 wd = texture2D( tWallD, vUvW ), wn = texture2D( tWallN, vUvW ), ww = texture2D( tWallW, vUvW ), wl = texture2D( tWallL, vUvW );
		if ( vOut.z > 0.02 ) { wd = mix( wd, textureLod( tWallD, vUvW, 4.0 ), vOut.z ); wn = mix( wn, textureLod( tWallN, vUvW, 4.0 ), vOut.z ); ww = mix( ww, textureLod( tWallW, vUvW, 3.0 ), vOut.z ); }
		vec2 p = ( wn.rg - 0.5 ) * 3.0; float r2 = dot( p, p ), o = ( 1.0 - r2 ) / ( 1.0 + r2 ); p *= 1.0 + o;
		gN = normalize( vec3( vOut.x * o + vOut.y * p.x, p.y, vOut.y * o - vOut.x * p.x ) );
		float away = length( vPW - cameraPosition );
		vec3 tip = vec3( 0.0 ); vec3 g = normalize( vPN );
		float broad = texture2D( tNoise, vQ.xy * 0.021 + vQ.z * 0.017 ).b, ragged = texture2D( tNoise, ( vQ.xy + vQ.zz ) * 0.11 ).a;
		float moss = smoothstep( 0.28, 0.72, ww.g + ( ragged - 0.5 ) * 0.5 ), loose = smoothstep( 0.55, 0.85, ww.b + ( ragged - 0.5 ) * 0.25 );
		// The black rock is one kind, and the pale has two of its own.
		float black = smoothstep( 0.12, 0.3, ww.b ) * ( 1.0 - loose );
		vec3 s = vec3( 0.0 ); vec3 t;
		float bare = 1.0 - max( moss, loose );
		// One kind of stone twice over: its cracks ten metres long everywhere, and the same a hand's breadth long for what is near.
		float close = 1.0 - smoothstep( 11.0, 19.0, away );
		if ( bare > 0.02 ) {
			float layer = black > 0.5 ? 1.0 : broad + ( ragged - 0.5 ) * 0.3 > 0.52 ? 2.0 : 0.0;
			t = vec3( 0.0 ); vec3 big = stoneAt( layer, vQ.yzx, g.yzx, 0.115, t ); tip += t.zxy * bare * 3.2;
			if ( close > 0.02 ) { t = vec3( 0.0 ); vec3 f = stoneAt( layer, vQ, g, 0.37, t ); big *= mix( 1.0, f.b * 2.0, close ); tip += t * close * bare * 2.6; }
			s += big * bare;
		}
		if ( loose > 0.02 ) { t = vec3( 0.0 ); float k = loose * ( 1.0 - moss ); s += stoneAt( 4.0, vQ, g, 0.42, t ) * k; tip += t * k * 2.0; }
		if ( moss > 0.02 ) { t = vec3( 0.0 ); s += stoneAt( 3.0, vQ, g, 0.55, t ) * moss; tip += t * moss * 2.0; }
		float near = MATTER_ON ? 1.0 - smoothstep( 6.0, 11.0, away ) : 0.0;
		if ( near > 0.01 && bare > 0.02 ) { t = vec3( 0.0 ); vec3 f = stoneAt( 2.0, vQ, g, 1.15, t ); s *= mix( 1.0, f.b * 2.0, near * bare ); tip += t * near * bare * 2.0; }
		// How wet: where it runs, and everywhere in the rain.
		gDamp = clamp( ww.r * ( 1.0 - moss * 0.7 ) + uWet * 0.7, 0.0, 1.0 );
		float l = clamp( s.b * 2.0, 0.25, 1.9 );
		diffuseColor.rgb = wd.rgb * 0.94 * mix( 1.0, l, mix( 0.78, 0.6, gDamp ) ) * mix( 1.0, 0.62, gDamp );
		gN = normalize( gN + tip * mix( 1.0, 0.55, gDamp ) );
		gRough = clamp( mix( 0.92 - 0.22 * l + 0.1 * moss, 0.13 + 0.16 * l, gDamp * ( 1.0 - 0.8 * moss ) ), 0.06, 1.0 );
		gOcc = ( wl.g * wl.g * 0.72 + wl.g * 0.42 + 0.045 ) * mix( 0.4, 1.0, wn.b ) * white( gN ); gShine = 1.0 + gDamp * 0.9; gGlint = MATTER_ON && gDamp > 0.1 ? window( gN, gRough ) * gDamp : 0.0;
		gSun = wl.r; gBounce = diffuseColor.rgb * wl.b * wl.b * 0.5 * vec3( 1.0, 0.86, 0.66 );
		// Moss is a sponge of little leaves: light goes in on one side of a cushion and comes out green on the other.
		gBounce += diffuseColor.rgb * vec3( 0.9, 1.15, 0.5 ) * moss * wl.r * 0.13;
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), uSnow * smoothstep( 0.45, 0.8, gN.y ) * smoothstep( 0.1, 0.4, wl.g ) );
	}
`;

/** The same for what lies about: it has no picture of its own, so this makes one up from where it lies. */
const LOOSE = /* glsl */`
	{
		vec3 g = normalize( vPN ), tip = vec3( 0.0 ), t;
		float broad = texture2D( tNoise, vQ.xz * 0.045 + vQ.y * 0.03 ).b, ragged = texture2D( tNoise, ( vQ.xy + vQ.zz ) * 0.17 ).a;
		float away = length( vPW - cameraPosition );
		// The stream goes up and down: as high as it has been this week it is black, and below that slimy.
		float h = vQ.y + POOL + ( ragged - 0.5 ) * 0.7, low = 1.0 - smoothstep( 0.35, 0.95, h );
		float spray = exp( - length( max( abs( vQ.xz + vec2( 0.0, 2.0 ) ) - vec2( 7.0, 2.0 ), 0.0 ) ) * 0.15 );
		float moss = smoothstep( 0.42, 0.80, g.y * 0.62 + ( broad - 0.5 ) * 0.9 + ( ragged - 0.5 ) * 0.5 + spray * 0.12 ) * smoothstep( 0.5, 1.1, h ) * smoothstep( 0.15, 0.4, vLit.g );
		float kind = smoothstep( 0.42, 0.58, fract( vLit.a * 7.3 ) + ( ragged - 0.5 ) * 0.2 );
		vec3 s = vec3( 0.0 );
		if ( moss < 0.98 ) {
			float layer = kind > 0.5 ? 1.0 : 0.0;
			t = vec3( 0.0 ); s = stoneAt( layer, vQ, g, 0.41, t ) * ( 1.0 - moss ); tip = t * ( 1.0 - moss ) * 2.6;
			float big = 1.0 - smoothstep( 10.0, 16.0, away );
			if ( MATTER_ON && big > 0.0 ) { t = vec3( 0.0 ); vec3 f = stoneAt( layer, vQ.zxy, g.zxy, 0.15, t ); s *= mix( 1.0, f.b * 2.0, big ); tip += t.yzx * ( 1.0 - moss ) * 2.6 * big; }
		}
		if ( moss > 0.02 ) { t = vec3( 0.0 ); s += stoneAt( 3.0, vQ, g, 0.6, t ) * moss; tip += t * moss * 2.0; }
		float near = MATTER_ON ? 1.0 - smoothstep( 7.0, 13.0, away ) : 0.0;
		if ( near > 0.01 ) { t = vec3( 0.0 ); vec3 f = stoneAt( 2.0, vQ, g, 1.25, t ); s *= mix( 1.0, f.b * 2.0, near * ( 1.0 - moss ) ); tip += t * near * ( 1.0 - moss ) * 2.2; }
		float l = clamp( s.b * 2.0, 0.22, 1.9 );
		gDamp = clamp( max( low, smoothstep( 0.35, 0.75, spray + ( ragged - 0.5 ) * 0.5 ) ) + uWet * 0.7, 0.0, 1.0 ) * ( 1.0 - moss * 0.6 );
		vec3 c = mix( vec3( 0.165, 0.150, 0.128 ), vec3( 0.205, 0.172, 0.130 ), broad ) * mix( 0.72, 1.2, ragged ) * ( 0.7 + 0.6 * vLit.a );
		c = mix( c, vec3( 0.030, 0.034, 0.018 ), ( 1.0 - smoothstep( 0.0, 0.35, h ) ) * 0.75 );
		c = mix( c, mix( vec3( 0.038, 0.050, 0.012 ), vec3( 0.082, 0.084, 0.020 ), ragged ), moss * 0.94 );
		diffuseColor.rgb = c * mix( 1.0, l, 0.85 ) * mix( 1.0, 0.45, gDamp );
		gN = normalize( g + tip * mix( 1.0, 0.6, gDamp ) );
		gRough = clamp( mix( 0.92 - 0.22 * l + 0.1 * moss, 0.11 + 0.16 * l, gDamp * ( 1.0 - 0.8 * moss ) ), 0.06, 1.0 );
		gOcc = ( vLit.g * vLit.g * 0.72 + vLit.g * 0.42 + 0.045 ) * white( gN ); gShine = 1.0 + gDamp * 0.9; gGlint = MATTER_ON && gDamp > 0.1 ? window( gN, gRough ) * gDamp : 0.0;
		gSun = vLit.r; gBounce = diffuseColor.rgb * vLit.b * vLit.b * 0.5 * vec3( 1.0, 0.86, 0.66 );
		gBounce += diffuseColor.rgb * vec3( 0.9, 1.15, 0.5 ) * moss * vLit.r * 0.09;
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), uSnow * smoothstep( 0.45, 0.8, gN.y ) );
	}
`;

/* The same two for the smallest phones, which have never heard of roughness: the pictures, one look at one kind of stone
   laid along the wall, and nothing worked out that could be left alone. */
const MAP_LEAN = /* glsl */`
	{
		vec4 wd = texture2D( tWallD, vUvW ), wn = texture2D( tWallN, vUvW ), wl = texture2D( tWallL, vUvW );
		if ( vOut.z > 0.02 ) { wd = mix( wd, textureLod( tWallD, vUvW, 4.0 ), vOut.z ); wn = mix( wn, textureLod( tWallN, vUvW, 4.0 ), vOut.z ); }
		vec2 p = ( wn.rg - 0.5 ) * 3.0; float r2 = dot( p, p ), o = ( 1.0 - r2 ) / ( 1.0 + r2 ); p *= 1.0 + o;
		vec3 s = texture2D( tOne, vUvW * vec2( 33.0, 13.0 ) ).rgb;
		gN = normalize( vec3( vOut.x * o + vOut.y * p.x, p.y, vOut.y * o - vOut.x * p.x ) + vec3( ( s.r - 0.5 ) * vOut.y, s.g - 0.5, ( 0.5 - s.r ) * vOut.x ) * 2.0 );
		diffuseColor.rgb = wd.rgb * clamp( s.b * 1.7 + 0.1, 0.25, 1.7 ) * ( 1.0 - 0.3 * uWet );
		gOcc = ( wl.g * wl.g + wl.g * 0.5 + 0.04 ) * mix( 0.45, 1.3, wn.b );
		gSun = wl.r; gBounce = diffuseColor.rgb * wl.b * wl.b * vec3( 0.5, 0.43, 0.33 );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), uSnow * smoothstep( 0.45, 0.8, gN.y ) );
	}
`;
const LOOSE_LEAN = /* glsl */`
	{
		vec3 g = normalize( vPN ), a = abs( g );
		vec2 q = a.y > max( a.x, a.z ) ? vQ.xz : a.x > a.z ? vQ.zy : vQ.xy;
		vec3 s = textureGrad( tOne, q * 0.4, dFdx( vQ.xz + vQ.yy ) * 0.4, dFdy( vQ.xz + vQ.yy ) * 0.4 ).rgb;
		float h = vQ.y + POOL, moss = smoothstep( 0.55, 0.85, g.y + ( s.b - 0.5 ) * 0.5 ) * smoothstep( 0.4, 1.0, h ) * smoothstep( 0.15, 0.4, vLit.g );
		vec3 c = vec3( 0.185, 0.161, 0.129 ) * ( 0.55 + 0.9 * vLit.a ) * mix( 0.42, 1.0, smoothstep( 0.2, 0.9, h ) );
		diffuseColor.rgb = mix( c, vec3( 0.066, 0.086, 0.019 ), moss * 0.9 ) * clamp( s.b * 1.7 + 0.1, 0.25, 1.7 ) * ( 1.0 - 0.3 * uWet );
		gN = normalize( g + vec3( s.r - 0.5, 0.0, s.g - 0.5 ) * 1.4 );
		gOcc = vLit.g * vLit.g + vLit.g * 0.5 + 0.04;
		gSun = vLit.r; gBounce = diffuseColor.rgb * vLit.b * vLit.b * vec3( 0.5, 0.43, 0.33 );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), uSnow * smoothstep( 0.45, 0.8, gN.y ) );
	}
`;

/** Stone that carries its own shadows. `loose`: what lies about, and not the wall. */
function createStone(tex, loose, DROP, lean) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { ...FIELD };
  for (const k of Object.keys(tex)) uniforms[k] = { value: tex[k] };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPW; varying vec3 vQ; varying vec3 vPN;\n${loose ? 'attribute vec4 aLit; varying vec4 vLit;' : 'attribute vec3 aOut; attribute vec2 aAt; varying vec3 vOut; varying vec2 vUvW;'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvQ = position; vPW = ( modelMatrix * vec4( position, 1.0 ) ).xyz; vPN = objectNormal; ${loose ? 'vLit = aLit;' : 'vUvW = aAt; vOut = aOut;'}`);
    // Little of the sky gets down here, and much off the white of the fall and off pale stone, which is not blue light: hence
    // the two lines at lights_fragment_end.
    s.fragmentShader = giveMatter(s.fragmentShader
      .replace('#include <common>', `#include <common>\n${loose ? 'varying vec4 vLit;' : 'varying vec3 vOut; varying vec2 vUvW;'} float gSun = 1.0;`)
      .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${loose ? '' : 'uniform sampler2D tWallD; uniform sampler2D tWallN; uniform sampler2D tWallW; uniform sampler2D tWallL;'}\n${lean ? PARS_LEAN : PARS}`)
      .replace('#include <map_fragment>', (loose ? (lean ? LOOSE_LEAN : LOOSE) : lean ? MAP_LEAN : MAP).replace(/POOL/g, DROP.toFixed(1)))
      .replace('#include <normal_fragment_maps>', `normal = normalize( ( viewMatrix * vec4( gN, 0.0 ) ).xyz );\n${grain('vPW', 'gN', '2.4', '0.9')}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\nreflectedLight.directDiffuse += gBounce * directionalLights[ 0 ].color;\n#endif\nreflectedLight.indirectDiffuse *= vec3( 1.10, 1.0, 0.82 ); reflectedLight.indirectSpecular *= vec3( 1.10, 1.0, 0.84 );\n${lean ? '' : 'if ( gGlint > 0.0 ) reflectedLight.indirectSpecular += skyLight( vec3( 0.0, 1.0, 0.0 ), 0.9 ) * gGlint * 1.7;'}`))
      .replace('vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = dotNL * directLight.color * gSun;');
  };
  m.customProgramCacheKey = () => `emeem-gorge${loose ? '-loose' : ''}${lean ? '-lean' : ''}`;
  return m;
}

/** Ferns and scrub, each lit as the place is where it stands. */
function createGreen(assets, tex) {
  const m = new THREE.MeshLambertMaterial({ map: assets.tex[`${tex}_d`], alphaTest: 0.38, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLit; varying vec3 vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
    s.fragmentShader = giveLeaf(s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLit;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vLit.b * vec3( 0.78, 0.84, 0.60 );')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vLit.r; reflectedLight.indirectDiffuse *= vLit.g * 0.9 + 0.2;'));
  };
  m.customProgramCacheKey = () => 'emeem-gorge-green';
  return m;
}

/** Water that finds its own way down beside the fall, and drips: threads that come apart where the rock falls back. */
function createRun() {
  const m = new THREE.MeshLambertMaterial({
    color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    // Where frames are added up, this says that what was here a frame ago is not the same water: see world/water.js.
    ...(THREE.ShaderChunk.common.includes('mipRead') ? { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor } : {}),
  });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, FIELD, { tNoise: MATTER.tNoise });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRun; attribute vec3 aLit; varying vec4 vRun; varying vec3 vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRun = aRun; vLit = aLit;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vRun; varying vec3 vLit; uniform float uTime;')
      .replace('#include <map_fragment>', /* glsl */`
	{
		// across, metres down, which one it is, and whether it drips
		float t = uTime * 0.55, x = vRun.x, d = vRun.y, k = vRun.z * 7.31, a;
		vec3 c = vec3( 0.66, 0.72, 0.74 );
		if ( vRun.w > 1.5 ) {
			// roots: a few of them side by side, each with its own bends, thinner toward the end
			a = 0.0; for ( int i = 0; i < 4; i ++ ) { float q = float( i ), b = ( texture2D( tNoise, vec2( k + q * 0.27, d * 0.13 ) ).a - 0.5 ) * 1.1 + ( q - 1.5 ) * 0.42; a = max( a, smoothstep( 0.10, 0.04, abs( x - b ) * ( 0.7 + d * ( 0.25 + 0.3 * fract( k + q * 0.37 ) ) ) ) ); }
			a *= smoothstep( 1.0, 0.9, abs( x ) ); c = vec3( 0.075, 0.052, 0.034 );
		} else if ( vRun.w > 0.5 ) {
			float hang = fract( d * 0.085 - t * 0.9 + k ), two = fract( d * 0.085 - t * 0.9 + k * 1.7 + 0.43 );
			a = ( smoothstep( 0.05, 0.0, hang ) + smoothstep( 0.03, 0.0, two ) ) * ( 1.0 - x * x ) * 0.8;
		} else {
			// A few threads that wander, part and meet, each only there where it catches the light.
			float w1 = ( texture2D( tNoise, vec2( k, d * 0.045 ) ).a - 0.5 ) * 1.5, w2 = ( texture2D( tNoise, vec2( k + 0.4, d * 0.07 ) ).a - 0.5 ) * 1.9;
			float n = texture2D( tNoise, vec2( x * 0.22 + k, d * 0.06 - t * 0.19 ) ).a, f = texture2D( tNoise, vec2( x * 0.9 + k, d * 0.13 - t * 0.47 ) ).a;
			float one = smoothstep( 0.30, 0.0, abs( x - w1 ) ), two = smoothstep( 0.16, 0.0, abs( x - w2 ) );
			a = ( one * smoothstep( 0.45, 0.76, n ) + two * smoothstep( 0.46, 0.76, f ) * 0.8 ) * ( 0.35 + 0.9 * f );
			a = min( a, 1.0 ) * smoothstep( 1.0, 0.75, abs( x ) ) * smoothstep( 0.0, 1.6, d ) * 0.62;
		}
		// Right at the lens a thread of water is a scratch on it.
		if ( vRun.w < 1.5 ) a *= smoothstep( 7.0, 17.0, 1.0 / gl_FragCoord.w );
		if ( a < 0.03 ) discard;
		diffuseColor = vec4( c, a );
	}`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vLit.x * 1.3; reflectedLight.indirectDiffuse *= 0.25 + 1.2 * vLit.y;');
  };
  m.customProgramCacheKey = () => 'emeem-gorge-run';
  return m;
}

/** Sun between two trees, on the mist that hangs in there. It lies along the beam and turns its broad side to whoever looks. */
function createBeam() {
  return new THREE.ShaderMaterial({
    name: 'gorge-beam', transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { uSun: { value: new THREE.Color(0, 0, 0) }, uTime: FIELD.uTime, tNoise: MATTER.tNoise },
    vertexShader: /* glsl */`
      attribute vec3 aFoot; attribute vec4 aBeam; varying vec3 vB; varying float vNear;
      const vec3 S = vec3( ${SUN.map((v) => v.toFixed(4)).join(', ')} );
      void main() {
        vec3 w = ( modelMatrix * vec4( aFoot + S * ( position.y * aBeam.x ), 1.0 ) ).xyz; vec3 to = cameraPosition - w;
        w += normalize( cross( S, to ) ) * position.x * aBeam.y * 1.9 * ( 0.75 + 0.25 * position.y ); vNear = length( to );
        vB = vec3( position.x, position.y, aBeam.z ); gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vB; varying float vNear; uniform vec3 uSun; uniform float uTime; uniform sampler2D tNoise;
      void main() {
        float n = texture2D( tNoise, vec2( vB.x * 0.10 + vB.z, vB.z * 3.0 ) ).a, drift = texture2D( tNoise, vec2( vB.x * 0.05 + vB.z + uTime * 0.004, vB.y * 0.35 - uTime * 0.006 ) ).a;
        float a = pow( max( 0.0, 1.0 - vB.x * vB.x ), 1.9 ) * ( 0.35 + 1.1 * n ) * ( 0.3 + 1.2 * drift );
        a *= smoothstep( 0.0, 0.22, vB.y ) * ( 1.0 - smoothstep( 0.55, 1.0, vB.y ) ) * smoothstep( 4.0, 14.0, vNear );
        gl_FragColor = vec4( uSun * a, 1.0 );
      }`,
  });
}

/* -------------------------------------------------------------- fetching */

/**
 * @param {object} ctx
 * @param {{DROP:number, FALL_HALF:number, old:THREE.Object3D}} o  old: what stands there until this does
 */
export function createGorge(ctx, { DROP, old }) {
  const { assets } = ctx;
  const props = ctx.world.props;
  const group = new THREE.Group();
  group.name = 'gorge';
  const log = { ready: false, built: false, began: 0, took: 0, steps: [], bytes: 0, error: '' };
  const renderer = () => ctx.engine.renderer;
  const level = () => (ctx.engine.level ?? 2);

  /** One thing at a time, with air between them, and the clock on each. */
  async function step(name, fn) {
    await wait(log.hurry ? 0 : 60);
    const a = performance.now();
    const r = fn();
    log.steps.push([name, +(performance.now() - a).toFixed(1)]);
    return r;
  }

  async function picture(name, srgb, max, over = THREE.ClampToEdgeWrapping) {
    const img = await retry(() => loadImage(`assets/${name}.webp`));
    let src = img;
    const k = Math.min(1, max / img.width);
    // Opened on another thread, and only then handed to the graphics chip.
    try { src = await createImageBitmap(img, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...(k < 1 ? { resizeWidth: Math.round(img.width * k), resizeHeight: Math.round(img.height * k), resizeQuality: 'medium' } : {}) }); } catch { /* as it is, then */ }
    const t = new THREE.Texture(src);
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = over;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    // The wall is mostly looked at face on, and the pictures that are added up look sideways for nothing.
    t.anisotropy = Math.min(level() > 2 ? 4 : 1, renderer().capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    await step(name, () => renderer().initTexture(t));
    if (src.close) src.close();
    t.source.data = { width: src.width || img.width, height: src.height || img.height };
    return t;
  }

  /** The tiles, in one array. Moss and gravel come out of the forest's own pictures. */
  async function tiles(size, names) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d', { willReadFrequently: true });
    const data = new Uint8Array(size * size * 4 * names.length);
    for (let i = 0; i < names.length; i++) {
      const own = names[i].startsWith('gorge');
      const imgs = await Promise.all((own ? [''] : ['_nor', '_diff']).map((s) => retry(() => loadImage(`assets/${names[i]}${s}.webp`))));
      const at = i * size * size * 4;
      for (let k = 0; k < imgs.length; k++) {
        // Opened and made the right size elsewhere, then read back in strips, which is the one thing that has to be done here.
        let img = imgs[k];
        try { img = await createImageBitmap(img, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: size, resizeHeight: size, resizeQuality: 'medium' }); } catch { /* as it is, then */ }
        for (let y = 0; y < size; y += 256) {
          await step(`${names[i]} ${y}`, () => {
            x.globalCompositeOperation = 'copy';
            x.drawImage(img, 0, img.height * y / size, img.width, img.height * 256 / size, 0, 0, size, 256);
            const d = x.getImageData(0, 0, size, 256).data;
            const to = at + y * size * 4;
            if (!k) data.set(d, to);
            else for (let q = 0; q < d.length; q += 4) data[to + q + 2] = Math.min(255, (d[q] * 0.3 + d[q + 1] * 0.6 + d[q + 2] * 0.1) * 1.3);
          });
        }
        if (img.close) img.close();
      }
    }
    const t = new THREE.DataArrayTexture(data, size, size, names.length);
    t.format = THREE.RGBAFormat;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    // One of them at a time. Nothing else about it may change in between: three takes it for another picture then, and starts afresh.
    for (let i = 0; i < names.length; i++) {
      t.addLayerUpdate(i);
      t.needsUpdate = true;
      await step('tiles', () => renderer().initTexture(t));
    }
    t.source.data.data = null;
    return t;
  }

  /* ---------------------------------------------------------- building */
  const parts = [];
  /** What is rock, for the water to find its way round. */
  const rocks = [];
  let beam = null;

  async function build() {
    log.began = performance.now();
    const [head, bin, { MeshoptDecoder }] = await Promise.all([
      retry(() => load('gorge/gorge.json', 'json')), retry(() => load('gorge/gorge.bin', 'arrayBuffer')), import('three/addons/libs/meshopt_decoder.module.js'),
    ]);
    await MeshoptDecoder.ready;
    const open = ([at, bytes, count, stride], index) => {
      const out = new Uint8Array(count * stride);
      const src = new Uint8Array(bin, at, bytes);
      if (index) MeshoptDecoder.decodeIndexBuffer(out, count, stride, src); else MeshoptDecoder.decodeVertexBuffer(out, count, stride, src);
      return out.buffer;
    };
    const points = (r) => {
      const p = new Uint16Array(open(r));
      const P = new Float32Array(r[2] * 3);
      const k = head.box.size / 16383;
      for (let i = 0; i < r[2]; i++) for (let q = 0; q < 3; q++) P[i * 3 + q] = p[i * 4 + q] * k + head.box.at[q];
      return P;
    };
    // The smallest phones get half the faces, a third of the ferns, and no beams.
    const lean = level() < 1;
    const small = lean ? 1024 : 2048;
    const maps = { tWallD: await picture('gorge/wall_d', true, small), tWallN: await picture('gorge/wall_n', false, small), tWallL: await picture('gorge/wall_l', false, small / 2) };
    const grit = {};
    if (lean) {
      grit.tOne = await picture('gorge/rock_b', false, 512, THREE.RepeatWrapping);
    } else {
      maps.tWallW = await picture('gorge/wall_w', false, small / 2);
      grit.tStone = await tiles(level() < 2 ? 512 : 1024, TILES);
    }
    const stone = createStone({ ...maps, ...grit }, false, DROP, lean);

    /* the wall */
    const W = head.wall;
    const pos = await step('points', () => points(W.p));
    const at = await step('places', () => {
      const g = new Uint16Array(open(W.uv));
      const n = W.uv[2];
      const uv = new Float32Array(n * 2);
      const out = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        uv[i * 2] = (g[i * 2] + 0.5) / head.grid[0];
        uv[i * 2 + 1] = (g[i * 2 + 1] + 0.5) / head.grid[1];
        const k = (g[i * 2] / (head.grid[0] - 1)) * (head.out.length - 1);
        const a = Math.min(head.out.length - 2, Math.floor(k));
        const t = head.out[a] + (head.out[a + 1] - head.out[a]) * (k - a);
        out[i * 3] = Math.cos(t);
        out[i * 3 + 1] = Math.sin(t);
      }
      return { uv, out };
    });
    /* Which way it faces at each point, a stretch at a time, and the faces sorted into six pieces of wall: near the pool the lens sees two. */
    const index = await step('faces', () => new Uint32Array(open(lean ? W.few : W.i, true)));
    const facing = new Float32Array(pos.length);
    const PIECES = 6;
    const which = new Uint8Array(index.length / 3);
    const size = new Uint32Array(PIECES);
    /* How far each point's bit of the picture is pulled, along the way it is pulled most. Where the wall turns away from it
       that is many times as far as elsewhere, and there the picture is taken blurred: what is pulled out long looks painted
       with a broad brush, and the stone that is laid over it from three sides is never pulled. */
    const rock = new Float32Array(pos.length / 3);
    const pulled = new Float32Array(pos.length / 3);
    const all = [0, 0];
    for (let from = 0; from < index.length; from += 27000) {
      await step('facing', () => {
        for (let i = from; i < Math.min(index.length, from + 27000); i += 3) {
          const a = index[i] * 3;
          const b = index[i + 1] * 3;
          const c = index[i + 2] * 3;
          const ux = pos[b] - pos[a]; const uy = pos[b + 1] - pos[a + 1]; const uz = pos[b + 2] - pos[a + 2];
          const vx = pos[c] - pos[a]; const vy = pos[c + 1] - pos[a + 1]; const vz = pos[c + 2] - pos[a + 2];
          const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
          const U = at.uv;
          const big = Math.hypot(nx, ny, nz);
          const pu = (U[index[i + 1] * 2] - U[index[i] * 2]) * 2; const pv = U[index[i + 1] * 2 + 1] - U[index[i] * 2 + 1];
          const qu = (U[index[i + 2] * 2] - U[index[i] * 2]) * 2; const qv = U[index[i + 2] * 2 + 1] - U[index[i] * 2 + 1];
          const flat = pu * qv - qu * pv;
          const d = 1 / (flat || 1e-9);
          const sx = (ux * qv - vx * pv) * d; const sy = (uy * qv - vy * pv) * d; const sz = (uz * qv - vz * pv) * d;
          const tx = (vx * pu - ux * qu) * d; const ty = (vy * pu - uy * qu) * d; const tz = (vz * pu - uz * qu) * d;
          const ss = sx * sx + sy * sy + sz * sz; const tt = tx * tx + ty * ty + tz * tz; const st = sx * tx + sy * ty + sz * tz;
          const far = Math.sqrt((ss + tt + Math.sqrt((ss - tt) * (ss - tt) + 4 * st * st)) * 0.5) * big;
          all[0] += big; all[1] += Math.abs(flat);
          for (let q = 0; q < 3; q++) { rock[index[i + q]] += big; pulled[index[i + q]] += far; }
          for (const q of [a, b, c]) { facing[q] += nx; facing[q + 1] += ny; facing[q + 2] += nz; }
          size[which[i / 3] = Math.min(PIECES - 1, Math.floor(at.uv[index[i] * 2] * PIECES))] += 3;
        }
      });
    }
    let shared;
    const list = Array.from(size, (n) => new Uint32Array(n));
    const box = Array.from(size, () => new THREE.Box3());
    await step('points', () => {
      const n8 = new Int8Array(pos.length / 3 * 4);
      for (let i = 0, k = 0; i < pos.length; i += 3, k += 4) { const l = 127 / (Math.hypot(facing[i], facing[i + 1], facing[i + 2]) || 1); n8[k] = facing[i] * l; n8[k + 1] = facing[i + 1] * l; n8[k + 2] = facing[i + 2] * l; }
      for (let i = 0, usual = Math.sqrt(all[0] / all[1]); i < rock.length; i++) at.out[i * 3 + 2] = Math.min(1, Math.max(0, (pulled[i] / (rock[i] * usual + 1e-9) - 1.3) / 1.2));
      shared = { position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(n8, 4, true), aAt: new THREE.BufferAttribute(at.uv, 2), aOut: new THREE.BufferAttribute(at.out, 3) };
    });
    // What is near the lens first, in strips two metres deep: it looks up the gorge all the way through, and stone
    // that is hidden by a rib in front of it is not worked out at all when the rib is there already.
    const order = new Uint32Array(index.length / 3);
    await step('order', () => {
      const STRIPS = 36;
      const begins = new Uint32Array(STRIPS + 1);
      const strip = new Uint8Array(order.length);
      for (let i = 0, k = 0; k < order.length; i += 3, k++) { strip[k] = Math.min(STRIPS - 1, Math.max(0, (pos[index[i] * 3 + 2] + 64) / 2)); begins[strip[k] + 1]++; }
      for (let s = 0; s < STRIPS; s++) begins[s + 1] += begins[s];
      for (let k = 0; k < order.length; k++) order[begins[strip[k]]++] = k;
    });
    const fill = new Uint32Array(PIECES);
    for (let from = 0; from < order.length; from += 12000) {
      await step('joined', () => {
        for (let t = from; t < Math.min(order.length, from + 12000); t++) {
          const f = order[t];
          const k = which[f];
          const to = list[k];
          const { min, max } = box[k];
          for (let q = f * 3; q < f * 3 + 3; q++) {
            const v = index[q];
            const x = pos[v * 3];
            const y = pos[v * 3 + 1];
            const z = pos[v * 3 + 2];
            to[fill[k]++] = v;
            if (x < min.x) min.x = x;
            if (y < min.y) min.y = y;
            if (z < min.z) min.z = z;
            if (x > max.x) max.x = x;
            if (y > max.y) max.y = y;
            if (z > max.z) max.z = z;
          }
        }
      });
    }
    await step('pieces', () => {
      list.forEach((ix, k) => {
        if (!ix.length) return;
        const g = new THREE.BufferGeometry();
        for (const name of Object.keys(shared)) g.setAttribute(name, shared[name]);
        g.setIndex(new THREE.BufferAttribute(ix, 1));
        g.boundingBox = box[k];
        g.boundingSphere = box[k].getBoundingSphere(new THREE.Sphere());
        const wall = new THREE.Mesh(g, stone);
        wall.name = 'gorge-wall';
        // The two ends of it stand beside the lens, the middle is behind the fall.
        wall.renderOrder = -0.1 * Math.abs(k - (PIECES - 1) / 2);
        rocks.push(wall);
        parts.push(wall);
      });
    });

    /* what has come down */
    const shapes = await step('stones', () => head.shapes.map((h) => {
      const less = lean && new Uint32Array(open(h.less, true));
      if (h.prop) return ['full', 'few'].map((_, k) => { const g = props.info[h.prop].lods[k]; return { p: g.attributes.position.array, n: g.attributes.normal.array, i: (!k && less) || g.index.array, by: h.by }; });
      return [h.full, h.few].map((f, k) => ({ p: new Int16Array(open(f.p)), n: new Int8Array(open(f.n)), i: (!k && less) || new Uint32Array(open(f.i, true)), by: 1 / 4000, four: true }));
    }));
    const light = new Uint8Array(open(head.stoneLight));
    const total = head.stoneLight[2];
    let faces = 0;
    for (const t of head.stones) faces += shapes[t[0]][t[1]].i.length;
    const P = new Float32Array(total * 3);
    const N = new Int8Array(total * 4);
    const I = new Uint32Array(faces);
    const m4 = new THREE.Matrix4();
    const m3 = new THREE.Matrix3();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const s3 = new THREE.Vector3();
    let pi = 0;
    let ii = 0;
    let one = 0;
    for (let from = 0; from < head.stones.length; from += 24) {
      await step('stones laid', () => {
        for (const t of head.stones.slice(from, from + 24)) {
          const g = shapes[t[0]][t[1]];
          const n = g.p.length / (g.four ? 4 : 3);
          m4.compose(v.set(t[2], t[3], t[4]), q.setFromEuler(e.set(t[9], t[8], t[10], 'YXZ')), s3.set(t[5], t[6], t[7]));
          m3.getNormalMatrix(m4);
          const w = g.four ? 4 : 3;
          for (let i = 0; i < n; i++) {
            const at3 = (pi + i) * 3;
            const at4 = (pi + i) * 4;
            v.set(g.p[i * w] * g.by, g.p[i * w + 1] * g.by, g.p[i * w + 2] * g.by).applyMatrix4(m4);
            P[at3] = v.x; P[at3 + 1] = v.y; P[at3 + 2] = v.z;
            v.set(g.n[i * 4], g.n[i * 4 + 1], g.n[i * 4 + 2]).applyMatrix3(m3).normalize();
            N[at4] = v.x * 127; N[at4 + 1] = v.y * 127; N[at4 + 2] = v.z * 127;
            light[at4 + 3] = (t[11] - 0.5) * 255;
          }
          // Two pebbles of three are left out on the smallest phones: its points are there, and nothing joins them up.
          if (!(lean && t[1] && one++ % 3 && t[5] < 0.7)) { for (let k = 0; k < g.i.length; k++) I[ii + k] = g.i[k] + pi; ii += g.i.length; }
          pi += n;
        }
      });
    }
    const heap = new THREE.BufferGeometry();
    heap.setAttribute('position', new THREE.BufferAttribute(P, 3));
    heap.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
    heap.setAttribute('aLit', new THREE.BufferAttribute(light, 4, true));
    heap.setIndex(new THREE.BufferAttribute(I.subarray(0, ii), 1));
    const stones = new THREE.Mesh(heap, createStone(grit, true, DROP, lean));
    stones.name = 'gorge-stones';
    stones.renderOrder = -0.3;       // they lie in front of the wall, at the bottom of it
    await step('bounds', () => heap.computeBoundingSphere());
    rocks.push(stones);
    parts.push(stones);

    /* what has got a hold */
    await step('green', () => {
      const mats = {};
      head.kinds.forEach((kind, k) => {
        const list = head.green.filter((t, i) => t[0] === k && (!lean || i % 4 === 0));
        const info = props.info[kind];
        if (!list.length || !info) return;
        const g = info.lods[Math.min(1, info.lods.length - 1)].clone();
        const lit = new Float32Array(list.length * 3);
        const mesh = new THREE.InstancedMesh(g, mats[info.tex] || (mats[info.tex] = createGreen(assets, info.tex)), list.length);
        list.forEach((t, i) => {
          // It leans out of the wall, toward the light.
          mesh.setMatrixAt(i, m4.compose(v.set(t[1], t[2], t[3]), q.setFromEuler(e.set(t[7] * 0.5, t[5], -t[6] * 0.5)), s3.set(t[4], t[4] * 1.35, t[4])));
          lit.set([t[8], t[9], 0.8 + 0.4 * ((i * 0.618) % 1)], i * 3);
        });
        g.setAttribute('aLit', new THREE.InstancedBufferAttribute(lit, 3));
        mesh.name = `gorge-${kind}`;
        parts.push(mesh);
      });
    });
    await step('trees', () => {
      const rim = [];
      head.trees.forEach((t, i) => {
        const [x, y, z, H, yaw, tilt, pine, sun, sky] = t;
        if (lean && i % 2) return;
        // What has come up on a ledge is young: thin, and lighter than the old ones along the top.
        const young = H < 7;
        const k = (0.5 + 0.3 * sun + 0.25 * sky) * (young ? 1.35 : 1) * (0.9 + 0.2 * ((i * 0.618) % 1));
        props.trees.put(rim, { x, y, z, yaw, H, wide: H * (H < 7 ? 0.105 : 0.058), foot: (young ? 0.016 : 0.026) * H, base: H * (pine ? 0.42 : 0.16), crown: pine ? 'pine_a' : H < 7 ? (i % 2 ? 'fir_y' : 'fir_z') : i % 2 ? 'fir_a' : 'fir_b', trunk: i % 2, bend: 0.5 + tilt * 2, bendDir: i, tint: young ? [k * 1.02, k * 1.12, k * 0.86] : [k, k, k], pine: !!pine });
        // Those beside the fall stand against the sky in the first second.
        rim[rim.length - 1].fine = level() > 1 && H > 7 && Math.abs(x) < 24 && z > -16;
      });
      const stand = new THREE.Group();
      props.trees.stand(rim, stand);
      stand.name = 'gorge-trees';
      parts.push(stand);
    });
    await step('log', () => {
      for (const t of head.logs) {
        const mesh = new THREE.Mesh(props.info[t.k].lods[lean ? 1 : 0], createScanMaterial(assets, t.k, 0.3 + 0.35 * t.lit[0] + 0.3 * t.lit[1]));
        mesh.position.set(t.x, t.y, t.z);
        mesh.rotation.set(t.tip, t.yaw, 0, 'YXZ');
        mesh.scale.setScalar(t.r);
        mesh.name = 'gorge-log';
        parts.push(mesh);
      }
    });
    await step('streams', () => {
      const R = head.runs;
      const raw = new Uint16Array(open(R.p));
      const k = head.box.size / 16383;
      const P = [];
      const A = [];
      const L = [];
      const N = [];
      const I = [];
      let m = 0;
      R.list.forEach(([n, w, nx, nz, drip], one) => {
        if (lean && one % 2) { m += n; return; }
        let down = 0;
        for (let i = 0; i < n; i++, m++) {
          const p = [0, 1, 2].map((q) => raw[m * 8 + q] * k + head.box.at[q]);
          if (i) down += Math.hypot(...[0, 1, 2].map((q) => p[q] - (raw[(m - 1) * 8 + q] * k + head.box.at[q])));
          const wide = w * (drip ? 1 : 0.5 + Math.min(1, down * 0.08));
          for (const side of [-1, 1]) {
            P.push(p[0] + nz * side * wide, p[1], p[2] - nx * side * wide);
            A.push(side, down, one, drip);
            N.push(nx, 0.25, nz);
            L.push(raw[m * 8 + 4] / 65535, raw[m * 8 + 5] / 65535, 0);
          }
          if (i) { const v = P.length / 3; I.push(v - 4, v - 2, v - 3, v - 3, v - 2, v - 1); }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('aRun', new THREE.Float32BufferAttribute(A, 4));
      g.setAttribute('aLit', new THREE.Float32BufferAttribute(L, 3));
      g.setIndex(I);
      const mesh = new THREE.Mesh(g, createRun());
      mesh.name = 'gorge-runs';
      mesh.renderOrder = 1;
      parts.push(mesh);
      if (lean || !head.shafts.length) return;
      const shape = new THREE.PlaneGeometry(2, 1, 1, 4).translate(0, 0.5, 0);
      const b = new THREE.InstancedBufferGeometry();
      b.setIndex(shape.index);
      b.setAttribute('position', shape.attributes.position);
      b.instanceCount = head.shafts.length;
      const foot = new Float32Array(head.shafts.length * 3);
      const how = new Float32Array(head.shafts.length * 4);
      head.shafts.forEach(([x, y, z, down, r], i) => {
        // From where it ends on the rock to well above the trees it comes between.
        const long = down + Math.max(4, -y / SUN[1]);
        foot.set([x - SUN[0] * down, y - SUN[1] * down, z - SUN[2] * down], i * 3);
        how.set([long, r, (i * 0.618) % 1, 0], i * 4);
      });
      b.setAttribute('aFoot', new THREE.InstancedBufferAttribute(foot, 3));
      b.setAttribute('aBeam', new THREE.InstancedBufferAttribute(how, 4));
      beam = new THREE.Mesh(b, createBeam());
      beam.name = 'gorge-beams';
      beam.frustumCulled = false;
      beam.renderOrder = 7;
      // As bright as the sun is today, and as there is mist for it to fall on.
      beam.onBeforeRender = () => { const { sun } = ctx.engine; beam.material.uniforms.uSun.value.copy(sun.color).multiplyScalar(sun.intensity * 0.036); };
      parts.push(beam);
    });
  }

  /**
   * Every piece of it is drawn once, where nobody sees it: eight dots of a picture that is thrown away. A graphics chip
   * gets its shapes, and finishes its programs, when something is first drawn with them, and not when it is asked to.
   */
  async function rehearse() {
    const gl = renderer();
    const { scene, camera, lens } = ctx.engine;
    const root = new THREE.Group();
    root.add(...parts);
    await wait(60);
    const a = performance.now();
    // With nothing set to draw into, because that is how the lens has its scenes drawn: in finished colours, as if straight
    // to the glass. Made for any other kind of picture they would all be made once more in the first frame of the shot.
    const made = gl.compileAsync(root, camera, scene);
    log.steps.push(['shaders', +(performance.now() - a).toFixed(1)]);
    await made;
    // Some browsers cannot say when a program is finished, and whoever asks for it before that stands still until it is.
    if (!gl.extensions.has('KHR_parallel_shader_compile')) await wait(log.hurry ? 0 : 2500);
    // The same kind of picture as the lens has: see post.js.
    const post = lens && lens.post;
    const tiny = new THREE.WebGLRenderTarget(8, 8, post ? { type: 'UNSIGNED_INT_2_10_10_10_REV', internalFormat: 'RGB10_A2', samples: post.upscaler ? 0 : 4, colorSpace: THREE.SRGBColorSpace } : { internalFormat: 'RGBA8', samples: 4, colorSpace: THREE.SRGBColorSpace });
    tiny.isXRRenderTarget = true;
    const hall = new THREE.Scene();
    const eye = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    eye.position.set(0, -20, -40);
    eye.lookAt(0, -25, 0);
    eye.updateMatrixWorld();
    for (const p of parts) {
      const list = [];
      p.traverse((x) => { if (x.isMesh) list.push(x); });
      for (const x of list) {
        await step(`send ${p.name}`, () => {
          // The same lamps as in the world, for a program is made for so and so many of them. They stay where they are: they
          // are only put on this list as well.
          const lamps = [];
          scene.traverseVisible((o) => { if (o.isLight) lamps.push(o); });
          hall.fog = scene.fog;
          hall.environment = scene.environment;
          hall.children = [x, ...lamps];
          const was = gl.getRenderTarget();
          const { autoUpdate, needsUpdate } = gl.shadowMap;
          const culled = x.frustumCulled;
          gl.shadowMap.autoUpdate = x.frustumCulled = false;
          // Right after the level has changed there is no shadow map, and without one the chip refuses whatever asks
          // for it. Then an empty one is made here; the next frame of the world fills it.
          gl.shadowMap.needsUpdate = lamps.some((l) => l.castShadow && l.shadow && !l.shadow.map);
          try { gl.setRenderTarget(tiny); gl.render(hall, eye); } finally {
            gl.setRenderTarget(was);
            gl.shadowMap.autoUpdate = autoUpdate;
            gl.shadowMap.needsUpdate = needsUpdate;
            x.frustumCulled = culled;
            hall.children = [];
          }
        });
      }
    }
    tiny.dispose();
  }

  let begun = false;
  /** Called when a run begins. Only the first one has anything to do. */
  function wake(hurry) {
    if (begun) return;
    begun = true;
    log.hurry = !!hurry;
    wait(hurry ? 0 : 3000).then(build).then(rehearse).then(() => {
      log.built = true;
    }).catch((e) => {
      // The gorge that came with the game is still standing there.
      log.error = String((e && e.stack) || e);
      console.warn(`gorge: ${log.error}`);
    });
  }

  /**
   * These are the walls from now on, if they are the new ones. The water says so, as soon as it knows its way round them:
   * that takes it some hundred frames in the forest, and whoever goes over the edge before that sees the other ones to
   * the end. So nobody waits at the edge, and no walls are changed in mid-fall.
   */
  function stand(list) {
    if (list !== rocks || log.ready) return;
    for (const p of parts) group.add(p);
    group.traverse((x) => { if (x.isMesh) { x.castShadow = x.receiveShadow = false; } });
    old.visible = false;
    // Only the wall was its own; the trees and stones are the forest's.
    old.traverse((x) => { if (x.name === 'falls-rock') x.geometry.dispose(); });
    log.took = performance.now() - log.began;
    log.ready = true;
  }

  return { group, wake, stand, log, rocks: () => (log.built ? rocks : null), get ready() { return log.ready; } };
}
