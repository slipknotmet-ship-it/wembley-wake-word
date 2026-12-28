import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { FIELD, FIELD_PARS } from './ground.js';

/**
 * world/water.js - the lake surface.
 *
 * Real water is three things at once: a mirror at a glancing angle, a window
 * when you look straight down, and a colour that deepens with depth. The world
 * is flat, so there is no lake bed to give a depth; distance from the shore
 * stands in for it, which is what a gently shelving lake looks like anyway.
 *
 * The mirror is the sky photograph itself, looked up along the reflected ray.
 * It costs one texture read and it always matches the sky, because it IS it.
 */
export function createWaterMaterial(assets, sunDir) {
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    ...SKY,
    ...FIELD,
    tN: { value: assets.tex.waterN },
    uSun: { value: new THREE.Vector3().copy(sunDir) },
    uSunC: { value: new THREE.Color(1, 1, 1) },
    uLight: { value: 1 },
    uP: { value: new THREE.Vector4(0, 0, 0, 0) },       // player x, z, wading, -
    uM: { value: new THREE.Vector4(0, 0, 0, 1) },       // the Protector, and its size
  };
  const m = new THREE.ShaderMaterial({
    name: 'water',
    uniforms,
    fog: true,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */`
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vW;
      uniform sampler2D tN;
      uniform vec3 uSun;
      uniform vec3 uSunC;
      uniform float uLight;
      uniform vec4 uP;
      uniform vec4 uM;
      #include <fog_pars_fragment>
      ${FIELD_PARS}
      // Rings spreading from a wader. Returns a slope and a crest.
      vec3 ring( vec2 p, vec4 who, float size ) {
        vec2 d = p - who.xy;
        float r = length( d ) / size;
        float a = who.z * exp( - r * 0.85 ) * smoothstep( 0.15, 0.6, r );
        float s = sin( r * 7.0 - uTime * 6.5 );
        return vec3( d / max( length( d ), 0.01 ) * s * a, smoothstep( 0.72, 1.0, s ) * a );
      }
      void main() {
        vec2 p = vW.xz;
        float f = lakeField( p );
        vec3 v = cameraPosition - vW;
        float dist = length( v );
        v /= dist;
        float far = smoothstep( 12.0, 80.0, dist );
        vec2 n = ( texture2D( tN, p * 0.075 + uTime * vec2( 0.010, 0.022 ) ).xy
                 + texture2D( tN, p.yx * 0.19 - uTime * vec2( 0.021, 0.013 ) ).xy
                 + texture2D( tN, p * 0.021 + uTime * vec2( - 0.004, 0.006 ) ).xy * 1.3 - 1.65 );
        vec3 r1 = ring( p, uP, 1.0 );
        vec3 r2 = ring( p, uM, 1.6 * uM.w );
        // Waves flatten into a mirror with distance: past a point you see only
        // their average, and drawing the waves themselves is just noise.
        vec2 sl = n * mix( 0.34, 0.075, far ) * ( 1.0 + uWet * 0.8 ) + ( r1.xy + r2.xy ) * 0.30;
        vec3 nw = normalize( vec3( - sl.x, 1.0, - sl.y ) );
        float c = max( dot( nw, v ), 0.0 );
        float fr = 0.025 + 0.975 * pow( 1.0 - c, 5.0 );
        vec3 rd = reflect( - v, nw );
        rd.y = abs( rd.y ) + 0.03;
        rd = normalize( rd );
        vec3 mirror = skyAt( rd, 1.5 );
        float deep = smoothstep( 0.0, 11.0, f );
        vec3 body = mix( vec3( 0.30, 0.42, 0.36 ), vec3( 0.045, 0.145, 0.165 ), deep ) * uLight * mix( vec3( 1.0 ), skyTint, 0.6 );
        // A touch of light coming through the backs of the waves.
        body += vec3( 0.02, 0.10, 0.09 ) * uLight * max( sl.y * 1.6, 0.0 );
        vec3 col = mix( body, mirror, clamp( fr * 1.05, 0.0, 0.92 ) );
        float gl = pow( max( dot( rd, uSun ), 0.0 ), 260.0 ) * 1.6 + pow( max( dot( rd, uSun ), 0.0 ), 28.0 ) * 0.10;
        col += uSunC * gl;

        // The waterline breathes in and out, and leaves a lace of foam.
        float swell = sin( uTime * 0.8 + p.x * 0.18 ) * 0.35;
        float edge = f + swell * 0.6 - 0.35;
        float lace = noise2( p * 2.6 + vec2( uTime * 0.12, 0.0 ) ) * 0.6 + noise2( p * 6.5 - uTime * 0.2 ) * 0.4;
        float foam = smoothstep( 0.0, 0.25, edge ) * ( 1.0 - smoothstep( 0.35, 1.9, edge ) ) * smoothstep( 0.42, 0.62, lace );
        foam = max( foam, ( r1.z + r2.z ) * 0.55 * smoothstep( 0.3, 0.6, lace ) );
        // Over the lip of the falls the water speeds up and breaks white.
        float lip = uLake.z * smoothstep( 7.0, 0.5, f ) * step( p.y, uLake.y );
        foam = max( foam, lip * smoothstep( 0.35, 0.7, noise2( vec2( p.x * 1.4, p.y * 0.5 + uTime * 2.6 ) ) ) );
        col = mix( col, vec3( 0.90, 0.94, 0.95 ) * skyTint * mix( 0.75, 1.0, uLight ), clamp( foam, 0.0, 0.9 ) );

        float a = smoothstep( - 0.05, 0.5, edge ) * mix( 0.42, 0.985, smoothstep( 0.0, 7.0, f ) );
        a = clamp( max( a, max( foam, fr * step( 0.0, edge ) ) ), 0.0, 1.0 );
        gl_FragColor = vec4( col, a );
        #include <fog_fragment>
      }`,
  });
  return m;
}
