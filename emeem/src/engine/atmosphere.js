import * as THREE from 'three';
import { MATTER, buildSkyLight, switches } from './matter.js';
import { layDown } from './field.js';

/**
 * engine/atmosphere.js
 *
 * ONE SKY, AND EVERYTHING FADES INTO IT.
 *
 * The background is a photograph. If distant geometry faded to a flat fog
 * colour instead, every tree would turn into a grey cut-out standing in front
 * of that photograph. So fog here does not have a colour: each fragment looks
 * up the photograph in its own direction and dissolves into that. The join
 * between the real world and the picture behind it disappears.
 *
 * It is done by replacing three's own fog chunks, so every material in the
 * game gets it, whoever wrote it. The extra uniforms are shared objects, added
 * to each program through a wrapper on onBeforeCompile - which is why this
 * module must be imported before any material is first rendered.
 *
 * Fog in three is applied after tone mapping and colour conversion, so all of
 * this works in display space, which is also the space the photograph is in.
 */

/** Live uniforms. The renderer writes them; every fogged material reads them. */
export const SKY = {
  skyPA: { value: null },            // panorama of the biome we are leaving
  skyPB: { value: null },            // ...and of the one we are entering
  skyMix: { value: 0 },
  skyFlip: { value: new THREE.Vector2(1, 1) },   // -1 shows that photograph from its other side: the sea is on the left there
  skyTint: { value: new THREE.Vector3(1, 1, 1) },
  skySat: { value: 1 },
  skyGamma: { value: 1 },
  skyHaze: { value: new THREE.Vector4(0.7, 0.72, 0.75, 0.7) },  // rgb + strength
  skyTurn: { value: 1 },             // -1 shows the sharp half of the sky behind you
  ...MATTER,                         // clouds, wind, soft shadows, the sky as light
};

export const SKY_PARS = /* glsl */`
uniform sampler2D skyPA;
uniform sampler2D skyPB;
uniform float skyMix;
uniform vec3 skyTint;
uniform float skySat;
uniform float skyGamma;
uniform vec4 skyHaze;
uniform float skyTurn;
uniform vec2 skyFlip;
vec2 skyUv( vec3 d ) {
	return vec2( atan( d.x * skyTurn, - d.z * skyTurn ) * 0.15915494 + 0.5, asin( clamp( d.y, - 1.0, 1.0 ) ) * 0.31830989 + 0.5 );
}
vec3 skyGrade( vec3 c ) {
	float l = dot( c, vec3( 0.299, 0.587, 0.114 ) );
	return pow( max( mix( vec3( l ), c, skySat ), 0.0 ), vec3( skyGamma ) ) * skyTint;
}
vec3 skyMist( vec3 c, float y ) {
	return mix( c, skyHaze.rgb, skyHaze.a * ( 1.0 - smoothstep( 0.0, 0.17, y ) ) );
}
// Below the horizon there is no photograph to show, only its bottom row. Drawn
// sharp that row smears into stripes, so it is averaged away as it is reached.
float skySoft( float y ) { return 1.0 - smoothstep( -0.012, 0.040, y ); }
// ONE HORIZON AT A TIME. Two photographs laid over each other are two photographs: trunks as
// tall as mountains stand in the sky and you look through them at snow. So the two are never
// both there. Mist comes up over the far country until the old horizon has gone, and when it
// goes down again the new one stands in it, the highest of it first. How much of it lies in
// this direction, 0 to 1. turn is round the horizon, once from 0 to 1.
float skyBank( float y, float turn ) {
	float up = 1.0 - abs( skyMix * 2.0 - 1.0 );
	float a = turn * 6.2831853;
	float roll = 0.5 * sin( a * 5.0 + 1.1 ) + 0.3 * sin( a * 11.0 + 4.0 ) + 0.2 * sin( a * 23.0 + 2.0 );
	float top = mix( - 0.32, 1.30, up * ( 0.45 + 0.55 * up ) ) + roll * 0.05;
	return 1.0 - smoothstep( top - 0.20, top + 0.16, y );
}
// And what colour it is: the haze of the place low down, and above it what both skies are
// overhead, where there is nothing in them that could be recognised.
vec3 skyBankOf( float y, vec2 uv ) {
	vec2 up = vec2( uv.x, max( uv.y, 0.72 ) );
	vec3 c = mix( textureLod( skyPA, up, 5.6 ).rgb, textureLod( skyPB, up, 5.6 ).rgb, smoothstep( 0.1, 0.9, skyMix ) );
	return mix( skyHaze.rgb, c, smoothstep( 0.02, 0.50, y ) * 0.85 );
}
vec3 skyAt( vec3 d, float lod ) {
	lod = max( lod, 4.8 * skySoft( d.y ) );
	d.y = max( d.y, 0.012 );
	vec2 uv = skyUv( d );
	bool two = skyMix > 0.5;
	vec2 at = vec2( 0.5 + ( uv.x - 0.5 ) * ( two ? skyFlip.y : skyFlip.x ), uv.y );
	vec3 c = two ? textureLod( skyPB, at, lod ).rgb : textureLod( skyPA, at, lod ).rgb;
	if ( skyMix > 0.001 ) c = mix( c, skyBankOf( d.y, uv ), skyBank( d.y, uv.x ) );
	return skyGrade( skyMist( c, d.y ) );
}
`;

THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
	varying vec3 vFogDir;
#endif
`;
THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
	vFogDir = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
#endif
`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying vec3 vFogDir;
	uniform float fogNear;
	uniform float fogFar;
	uniform float uMirrored;
	${SKY_PARS}
#endif
`;
THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
	float fogDist = length( vFogDir );
	float fogFactor = smoothstep( fogNear, fogFar, fogDist );
	// In the mirror (engine/mirror.js) what the haze takes becomes a HOLE, and the
	// water puts its own sky in it. Painted sky would sit on the waves as a pale block.
	if ( uMirrored > 0.5 ) gl_FragColor *= 1.0 - fogFactor;
	else if ( fogFactor > 0.002 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, skyAt( vFogDir / fogDist, 2.0 ), fogFactor );
#endif
`;

const INNER = Symbol('inner');
const OUTER = Symbol('outer');
const none = () => {};
Object.defineProperty(THREE.Material.prototype, 'onBeforeCompile', {
  configurable: true,
  get() {
    if (!this[OUTER]) {
      const mat = this;
      const outer = function onBeforeCompile(shader, renderer) {
        Object.assign(shader.uniforms, SKY);
        (mat[INNER] || none).call(mat, shader, renderer);
        layDown(shader);                // how wet and how white it is, at that very spot
        shader.vertexShader = switches() + shader.vertexShader;
        shader.fragmentShader = switches() + shader.fragmentShader;
      };
      // three keys its program cache on this function's SOURCE. Two materials
      // with different patches must not look alike because both are wrapped.
      outer.toString = () => String(mat[INNER] || none);
      this[OUTER] = outer;
    }
    return this[OUTER];
  },
  set(fn) { this[INNER] = fn; },
});
/**
 * The patch a material was given, without the wrapper. Anything that wants to add
 * to a patch has to build on this one: reading onBeforeCompile gives back the
 * wrapper, and a patch that calls the wrapper calls itself.
 */
export const patchOf = (mat) => mat[INNER] || none;

const DEG = Math.PI / 180;

/** The dome: the sharp photograph ahead of you, the small panorama all round. */
export function createSkyDome(info) {
  const uniforms = {
    ...SKY,
    skyFA: { value: null },
    skyFB: { value: null },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uMoon: { value: new THREE.Vector3(-0.42, 0.44, -0.79).normalize() },
  };
  const az = (info && info.az) || 150;
  const el0 = info ? info.el0 : -8;
  const el1 = info ? info.el1 : 48;
  const material = new THREE.ShaderMaterial({
    name: 'sky',
    uniforms,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
    toneMapped: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4( mat3( viewMatrix ) ) * vec4( position, 1.0 );
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform sampler2D skyFA;
      uniform sampler2D skyFB;
      uniform float uNight;
      uniform float uTime;
      uniform vec3 uMoon;
      ${SKY_PARS}
      float h3( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
      void main() {
        vec3 d = normalize( vDir );
        float soft = skySoft( d.y );
        float lod = 4.8 * soft;
        d.y = max( d.y, 0.012 );
        vec2 uv = skyUv( d );
        bool two = skyMix > 0.5;
        vec2 at = vec2( 0.5 + ( uv.x - 0.5 ) * ( two ? skyFlip.y : skyFlip.x ), uv.y );
        vec2 f = vec2( ( at.x - 0.5 ) * ${(360 / az).toFixed(5)} + 0.5, ( ( uv.y - 0.5 ) * 180.0 - ${el0.toFixed(1)} ) / ${(el1 - el0).toFixed(1)} );
        float e = smoothstep( 0.0, 0.08, f.x ) * smoothstep( 0.0, 0.08, 1.0 - f.x ) * ( 1.0 - smoothstep( 0.86, 0.99, f.y ) ) * ( 1.0 - soft );
        vec3 a = two ? textureLod( skyPB, at, lod ).rgb : textureLod( skyPA, at, lod ).rgb;
        if ( e > 0.0 ) a = mix( a, two ? textureLod( skyFB, f, 0.0 ).rgb : textureLod( skyFA, f, 0.0 ).rgb, e );
        float bank = 0.0;
        if ( skyMix > 0.001 ) { bank = skyBank( d.y, uv.x ); a = mix( a, skyBankOf( d.y, uv ), bank ); }
        vec3 c = skyGrade( skyMist( a, d.y ) );
        if ( uNight > 0.01 ) {
          vec3 g = d * 150.0;
          vec3 cell = floor( g );
          float r = h3( cell );
          float s = smoothstep( 0.985, 1.0, r ) * ( 1.0 - smoothstep( 0.10, 0.42, length( fract( g ) - 0.5 ) ) );
          s *= 0.6 + 0.4 * sin( uTime * ( 1.0 + r * 3.0 ) + r * 400.0 );
          float up = smoothstep( 0.16, 0.5, d.y );
          float m = dot( d, uMoon );
          float disc = smoothstep( 0.99925, 0.99950, m );
          c += uNight * ( 1.0 - 0.85 * bank ) * ( vec3( 0.85, 0.9, 1.0 ) * s * up + vec3( 0.95, 0.96, 0.9 ) * disc * 0.95
             + vec3( 0.35, 0.42, 0.6 ) * pow( max( m, 0.0 ), 180.0 ) * 0.55 );
        }
        c += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;
        gl_FragColor = vec4( c, 1.0 );
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 50;       // after every opaque thing: only the gaps get shaded
  return { mesh, uniforms, DEG };
}

/**
 * A reflection map per sky, for the hand, the Protector and anything glossy,
 * measured from the real, brighter-than-white sky with our own sun put into it.
 */
export const buildEnvironments = (renderer, skies, sunDir) => buildSkyLight(renderer, skies, sunDir);
