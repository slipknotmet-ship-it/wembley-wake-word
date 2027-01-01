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
  skyVeil: { value: 0 },             // 1 on the road: there one photograph becomes the next in haze, see createSkyDome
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
vec3 skyAt( vec3 d, float lod ) {
	lod = max( lod, 4.8 * skySoft( d.y ) );
	d.y = max( d.y, 0.012 );
	vec2 uv = skyUv( d );
	vec3 c = textureLod( skyPA, uv, lod ).rgb;
	if ( skyMix > 0.001 ) c = mix( c, textureLod( skyPB, uv, lod ).rgb, skyMix );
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
      uniform float skyVeil;
      uniform float uNight;
      uniform float uTime;
      uniform vec3 uMoon;
      ${SKY_PARS}
      // Two photographs laid over each other are two photographs: house fronts as tall as
      // mountains stand in the sky, and you look through them. So while one becomes the
      // other both go into thick haze, and only what is soft in them is ever mixed: the new
      // one is nothing but soft until the old one has nearly gone.
      vec3 skyFar( sampler2D t, vec2 uv, float lod, float veil ) {
        lod = max( lod, 4.3 * veil );
        if ( veil < 0.01 ) return textureLod( t, uv, lod ).rgb;
        vec2 o = vec2( 0.5, 1.0 ) * exp2( lod ) / 1024.0;
        return 0.25 * ( textureLod( t, uv + o * vec2( 0.9, 0.4 ), lod ).rgb + textureLod( t, uv + o * vec2( -0.4, 0.9 ), lod ).rgb
          + textureLod( t, uv + o * vec2( -0.9, -0.4 ), lod ).rgb + textureLod( t, uv + o * vec2( 0.4, -0.9 ), lod ).rgb );
      }
      float h3( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
      void main() {
        vec3 d = normalize( vDir );
        float soft = skySoft( d.y );
        float lod = 4.8 * soft;
        vec2 veil = skyVeil * smoothstep( 0.01, 0.28, vec2( skyMix, 1.0 - skyMix ) ) * step( 0.001, skyMix );
        d.y = max( d.y, 0.012 );
        vec2 uv = skyUv( d );
        vec2 f = vec2( ( uv.x - 0.5 ) * ${(360 / az).toFixed(5)} + 0.5, ( ( uv.y - 0.5 ) * 180.0 - ${el0.toFixed(1)} ) / ${(el1 - el0).toFixed(1)} );
        float e = smoothstep( 0.0, 0.08, f.x ) * smoothstep( 0.0, 0.08, 1.0 - f.x ) * ( 1.0 - smoothstep( 0.86, 0.99, f.y ) ) * ( 1.0 - soft );
        vec2 sharp = e * ( 1.0 - smoothstep( 0.0, 0.75, veil ) );
        vec3 a = skyFar( skyPA, uv, lod, veil.x );
        if ( sharp.x > 0.0 ) a = mix( a, textureLod( skyFA, f, 0.0 ).rgb, sharp.x );
        if ( skyMix > 0.001 ) {
          vec3 b = skyFar( skyPB, uv, lod, veil.y );
          if ( sharp.y > 0.0 ) b = mix( b, textureLod( skyFB, f, 0.0 ).rgb, sharp.y );
          a = mix( a, b, skyMix );
        }
        a = mix( a, skyHaze.rgb, 0.16 * min( veil.x, veil.y ) );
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
          c += uNight * ( vec3( 0.85, 0.9, 1.0 ) * s * up + vec3( 0.95, 0.96, 0.9 ) * disc * 0.95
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
