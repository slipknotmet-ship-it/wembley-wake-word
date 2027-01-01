import * as THREE from 'three';
import { FIELD } from './ground.js';
import { MATTER, WIND_DIR } from '../engine/matter.js';

/**
 * world/buildingBreath.js - what the houses breathe: smoke from a pot, steam from a cellar
 * grating, and the glow a lamp makes of damp air.
 *
 * Each has a cause you can point at. Smoke leaves a chimney that stands there, steam a
 * grating that is in the wall, a halo sits round a lamp that is lit. Nothing of it crosses
 * the street, and nothing lies on the ground: a light that does is a fault, not weather.
 *
 * All of it is one draw of at most two hundred small cards. buildings.js makes the list
 * anew with the list of houses: begin(), puffs() and halo() as often as needed, end().
 * The cards are mixed in with their light already multiplied by their cover, so that smoke
 * (which covers) and a halo (which only adds) can share the draw.
 */
const SOURCES = 12, EACH = 8, HALOS = 64;
const MOST = SOURCES * EACH + HALOS;

const VERT = /* glsl */`
	attribute vec4 aAt; attribute vec4 aSay;
	uniform float uTime; uniform vec3 uSkyL; uniform float uNightP; uniform float uWet; uniform float uMirrored;
	varying vec2 vQ; varying vec4 vC; varying vec2 vS;
	#include <common>
	void main() {
		vQ = position.xy; vS = vec2( aSay.x, aAt.w );
		vec3 w = aAt.xyz; float size = aSay.y, cover = 0.0;
		if ( aAt.w < 1.5 ) {
			// 0 smoke, 1 steam: how old this puff is, how high it gets, how far the wind has it.
			float steam = aAt.w, k = fract( uTime * mix( 0.13, 0.30, steam ) * ( 0.85 + 0.3 * aSay.w ) + aSay.x );
			float n = aSay.x * 40.0 + aSay.w * 9.0;
			w.y += mix( 3.4, 1.7, steam ) * k * ( 1.6 - 0.6 * k );
			w.xz += vec2( ${WIND_DIR.x.toFixed(3)}, ${WIND_DIR.y.toFixed(3)} ) * mix( 6.5, 0.9, steam ) * k * mix( k, 1.0, 0.3 );
			w.xz += vec2( sin( n + k * 5.0 ), cos( n * 1.7 + k * 4.0 ) ) * ( 0.05 + 0.30 * k );
			size = mix( 0.30 + 2.6 * k, 0.16 + 0.95 * k, steam ) * size;
			cover = smoothstep( 0.0, 0.10, k ) * pow( 1.0 - k, 1.5 ) * aSay.z;
			// Cold damp air shows it better than dry.
			cover *= mix( 0.72, 0.38, steam ) * ( 1.0 + 0.3 * uWet );
			vec3 lit = uSkyL * mix( vec3( 0.185, 0.182, 0.180 ), vec3( 0.25, 0.257, 0.265 ), steam );
			vC = vec4( min( lit, vec3( 1.0 ) ), cover );
		} else {
			// Twice as far in the rain, when there is more for the light to meet.
			cover = uNightP * aSay.z * ( 0.8 + 0.5 * uWet );
			size *= 1.0 + 0.5 * uWet;
			vC = vec4( vec3( 1.0, 0.66, 0.32 ) * cover, 0.0 );
		}
		vec3 v = cameraPosition - w; float far = length( v ); v /= max( far, 0.01 );
		// A halo hangs round its lamp on all sides; the card stands in front, where no wall can cut it.
		if ( aAt.w > 1.5 ) w += v * min( size * 0.8, far * 0.5 );
		vec3 X = normalize( vec3( v.z, 0.0, - v.x ) ), Y = cross( v, X );
		float turn = aAt.w < 1.5 ? aSay.x * 6.28 + uTime * 0.12 * ( aSay.w - 0.5 ) : 0.0, c = cos( turn ), s = sin( turn );
		vec2 q = mat2( c, s, - s, c ) * position.xy;
		float seen = exp( - far * 0.013 ) * smoothstep( 0.6, 2.2, far );
		if ( aAt.w < 1.5 ) vC.a *= seen; else vC.rgb *= seen;
		gl_Position = projectionMatrix * viewMatrix * vec4( w + ( X * q.x + Y * q.y ) * size, 1.0 );
		if ( cover * seen < 0.004 || uMirrored > 0.5 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
	}`;
const FRAG = /* glsl */`
	uniform sampler2D tNoise; uniform float uTime;
	varying vec2 vQ; varying vec4 vC; varying vec2 vS;
	#include <common>
	void main() {
		float r = length( vQ );
		if ( r > 1.0 ) discard;
		if ( vS.y < 1.5 ) {
			// Wisps, not balls: the noise eats into the puff from its rim, and turns over inside it as it goes.
			float n = texture2D( tNoise, vQ * 0.060 + vS.x * 7.0 + uTime * 0.006 ).a * 0.6 + texture2D( tNoise, vQ * 0.17 + vS.x * 3.0 - uTime * 0.011 ).b * 0.4;
			float d = 1.0 - r, a = d * ( 2.0 - d ) * smoothstep( 0.34, 0.98, n * 1.05 + d * 0.50 ) * vC.a;
			// The side toward the light is the brighter one.
			gl_FragColor = vec4( vC.rgb * ( 0.90 + 0.12 * vQ.y ) * a, a );
		} else {
			// What a lamp makes of mist falls off with the distance, and then is gone.
			float g = ( 1.0 - r ) * ( 1.0 - r ), h = 0.55 * g * g + 0.20 * g;
			gl_FragColor = vec4( vC.rgb * h, 0.0 );
		}
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}`;

/** @param {{value:number}} night 1 when the lamps are lit */
export function createBreath(night) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(MOST * 4), say = new Float32Array(MOST * 4);
  const A = [at, say].map((d) => new THREE.InstancedBufferAttribute(d, 4).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aAt', A[0]); g.setAttribute('aSay', A[1]);
  g.instanceCount = 0;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    name: 'house-breath', vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: FIELD.uTime, uWet: FIELD.uWet, uSkyL: MATTER.uSkyL, uMirrored: MATTER.uMirrored, tNoise: MATTER.tNoise, uNightP: night },
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, premultipliedAlpha: true,
  }));
  mesh.name = 'house breath';
  mesh.userData.noMirror = true;
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.castShadow = mesh.receiveShadow = false;
  mesh.renderOrder = 39;
  mesh.visible = false;
  let n = 0, pots = 0, lamps = 0;
  const add = (x, y, z, kind, a, b, c, d) => {
    const i = n++ * 4;
    at[i] = x; at[i + 1] = y; at[i + 2] = z; at[i + 3] = kind; say[i] = a; say[i + 1] = b; say[i + 2] = c; say[i + 3] = d;
  };
  return {
    mesh,
    begin() { n = pots = lamps = 0; },
    /** One that smokes. kind: 0 a chimney, 1 a grating with a boiler behind it; much: 0..1 */
    puffs(x, y, z, kind, much, die) {
      if (pots >= SOURCES) return;
      pots++;
      for (let i = 0; i < EACH; i++) add(x, y, z, kind, (i + die) / EACH, 0.85 + 0.3 * die, much, (die * 7.3 + i * 0.37) % 1);
    },
    /** A lamp that is lit: size in metres, strength 0..1. */
    halo(x, y, z, size, much) {
      if (lamps >= HALOS) return;
      lamps++;
      add(x, y, z, 2, 0, size, much, 0);
    },
    end() {
      g.instanceCount = n; mesh.visible = n > 0;
      if (n) for (const b of A) { b.clearUpdateRanges(); b.addUpdateRange(0, n * 4); b.needsUpdate = true; }
    },
    get count() { return { cards: n, pots, lamps }; },
  };
}
