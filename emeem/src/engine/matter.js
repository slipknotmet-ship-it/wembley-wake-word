import * as THREE from 'three';

/**
 * engine/matter.js
 *
 * WHAT THINGS ARE MADE OF, and how light meets them.
 *
 * Every surface in the world is a photograph, and a photograph alone is matt:
 * wet stone and dry bark answer the light in exactly the same way. This module
 * holds what they were missing, once, for everybody:
 *
 *   a sun highlight and a reflected sky, both ruled by the scan's own roughness
 *   the scan's own shading in its cracks
 *   grain close up, from a noise texture made here at start-up
 *   clouds that drift over the land, and gusts that travel through it
 *   shadows that are sharp where they touch and soft where they do not
 *
 * It is written into three's own shader chunks and into the patches the world's
 * materials already carry, so nothing had to become a heavier material, and it
 * costs one uniform to turn down: MATTER.uMatter.x is the quality tier, and at
 * tier 0 every branch in here is skipped.
 *
 * THE PACKED NORMAL MAP. Two channels are enough for a normal, because the third
 * follows from them. So the blue channel carries the scan's roughness and the
 * alpha its ambient occlusion: two more maps for no more reads.
 */

/**
 * Set once, before the first shader is built: true on a phone that starts on the
 * lowest tier. It will never climb off it, so instead of a switch that is always
 * off it gets shaders without any of this in them, exactly as long as they were.
 * Everyone else gets switches, because they may have to step down in mid-run and
 * building shaders then would be the hitch they are stepping down to escape.
 *
 * `studio` is a page that begins on the fifth level, and `text` the longer pieces that
 * are only in its shaders (engine/studio/shaders.js), or nothing if they did not come.
 */
export const BUILD = { lean: false, studio: false, text: null };
export const switches = () => (BUILD.lean
  ? '#define LEAN\n#define MATTER_ON false\n#define SOFT_ON false\n#define MIRROR_ON false\n#define GUSTS_ON false\n'
  : '#define MATTER_ON ( uMatter.x > 0.5 )\n#define SOFT_ON ( uPenumbra.w > 0.5 )\n#define MIRROR_ON ( uMirrorOn > 0.0 )\n#define GUSTS_ON ( uWind.z > 0.001 )\n');

/** Live uniforms, shared by every material (atmosphere.js hands them out). */
export const MATTER = {
  tNoise: { value: null },
  tMirror: { value: null },                        // what stands over the water, upside down
  uMirror: { value: new THREE.Matrix4() },         // from a point at y = 0 to its place in that picture
  uMirrorOn: { value: 0 },                         // how much of it there is: it fades in and out
  uMirrored: { value: 0 },                            // 1 while the mirror's own picture is being drawn
  tBlock: { value: null },                         // how far above the ground whatever shades you is
  tLightA: { value: null },                        // the sky as light, brighter than white can be
  tLightB: { value: null },
  uSkyL: { value: new THREE.Vector3(1, 1, 1) },    // what the hour and the weather leave of it
  uMatter: { value: new THREE.Vector4(0, 0, 0, 0) },  // tier, depth of cloud shadow, shadow taps, share of the sun that gets through on average
  uCloud: { value: new THREE.Vector4(0, 0, 1 / 310, 0) },  // drift x, drift z, size, depth of a wood's shade
  uWind: { value: new THREE.Vector4(0, 0, 0, 0) },    // drift x, drift z of the gusts, strength, seconds
  uSlant: { value: new THREE.Vector2(0, 0) },      // how far a shadow slides per metre of height
  uPenumbra: { value: new THREE.Vector4(0, 0, 0, 0) },  // see shadows.js
  uBlockAt: { value: new THREE.Vector3(0, 0, 0) },
  uGroundRow: { value: new THREE.Vector4(0, 0, 0, 0) },
};

/** The way the wind blows, everywhere: grass, crowns, dust and leaves agree. */
export const WIND_DIR = new THREE.Vector2(0.93, 0.36).normalize();
const CLOUD_SPEED = 2.2;     // metres a second over the ground: slower than you walk, or it is a searchlight
const GUST_SPEED = 7.5;
const GUST_SIZE = 74;        // metres before the pattern of gusts repeats

/* ------------------------------------------------------------ the noise */

export const NOISE_SIZE = 256;
let field = null;

/**
 * One tiling picture of noise, made at start-up, so it is not a download.
 *   r, g - the slope of a fine grain, for detail normals
 *   b    - broad and cloudy: cloud shadows, puddles, stains
 *   a    - half that size: gusts of wind, ragged edges
 * The last two are levelled so that every value is equally common. A threshold
 * of 0.7 then means exactly "three tenths of the ground", which makes puddles
 * and clouds something you can set instead of something you hunt for.
 */
export function buildNoise() {
  const N = NOISE_SIZE;
  let s = 20077;
  const rnd = () => { s = (Math.imul(s, 48271) >>> 0) % 2147483647; return s / 2147483647; };
  const lattice = new Float32Array(4096);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rnd();
  const octave = (out, cells, amp, seed) => {
    const k = cells / N;
    for (let y = 0; y < N; y++) {
      const fy = y * k;
      const y0 = Math.floor(fy);
      let v = fy - y0; v = v * v * v * (v * (v * 6 - 15) + 10);
      const a = ((y0 % cells) * cells + seed);
      const b = (((y0 + 1) % cells) * cells + seed);
      for (let x = 0; x < N; x++) {
        const fx = x * k;
        const x0 = Math.floor(fx);
        let u = fx - x0; u = u * u * u * (u * (u * 6 - 15) + 10);
        const x1 = (x0 + 1) % cells;
        const p = lattice[(a + x0) & 4095] * (1 - u) + lattice[(a + x1) & 4095] * u;
        const q = lattice[(b + x0) & 4095] * (1 - u) + lattice[(b + x1) & 4095] * u;
        out[y * N + x] += (p * (1 - v) + q * v) * amp;
      }
    }
  };
  const level = (h) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < h.length; i++) { if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i]; }
    const B = 2048;
    const bins = new Float32Array(B + 1);
    const k = (B - 1) / (hi - lo);
    for (let i = 0; i < h.length; i++) bins[Math.floor((h[i] - lo) * k) + 1]++;
    for (let i = 1; i <= B; i++) bins[i] += bins[i - 1];
    for (let i = 0; i < h.length; i++) { const f = (h[i] - lo) * k; const j = Math.floor(f); h[i] = (bins[j] + (bins[j + 1] - bins[j]) * (f - j)) / h.length; }
  };
  const fine = new Float32Array(N * N);
  octave(fine, 32, 0.5, 11); octave(fine, 64, 0.32, 977); octave(fine, 128, 0.18, 31);
  const broad = new Float32Array(N * N);
  octave(broad, 3, 0.52, 5); octave(broad, 6, 0.26, 700); octave(broad, 12, 0.13, 1301); octave(broad, 24, 0.06, 90); octave(broad, 48, 0.03, 555);
  const mid = new Float32Array(N * N);
  octave(mid, 7, 0.5, 2100); octave(mid, 14, 0.27, 330); octave(mid, 28, 0.15, 1717); octave(mid, 56, 0.08, 44);
  level(broad); level(mid);
  const d = new Uint8Array(N * N * 4);
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = fine[y * N + ((x + 1) % N)] - fine[y * N + ((x + N - 1) % N)];
      const dy = fine[((y + 1) % N) * N + x] - fine[((y + N - 1) % N) * N + x];
      d[i * 4] = byte(0.5 + dx * 1.5);
      d[i * 4 + 1] = byte(0.5 + dy * 1.5);
      d[i * 4 + 2] = byte(broad[i]);
      d[i * 4 + 3] = byte(mid[i]);
    }
  }
  field = d;
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  MATTER.tNoise.value = t;
  return t;
}

/** The same noise, for the CPU: channel 2 or 3 at texture coordinates u, v. */
export function noiseAt(u, v, ch) {
  if (!field) buildNoise();
  const N = NOISE_SIZE;
  const x = (u - Math.floor(u)) * N - 0.5;
  const y = (v - Math.floor(v)) * N - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const a = ((x0 + N) % N) * 4 + ch;
  const b = ((x0 + 1) % N) * 4 + ch;
  const r = ((y0 + N) % N) * N * 4;
  const q = ((y0 + 1) % N) * N * 4;
  return ((field[r + a] * (1 - fx) + field[r + b] * fx) * (1 - fy) + (field[q + a] * (1 - fx) + field[q + b] * fx) * fy) / 255;
}

/* ------------------------------------------------------------- the GLSL */

/** Gusts travelling over the land, 0 calm to 1. For vertex and fragment shaders alike. */
export const WIND_PARS = /* glsl */`
uniform sampler2D tNoise;
uniform vec4 uWind;
const vec2 WIND = vec2( ${WIND_DIR.x.toFixed(4)}, ${WIND_DIR.y.toFixed(4)} );
float gustAt( vec2 p ) {
	if ( ! GUSTS_ON ) return 0.0;
	float g = textureLod( tNoise, p * ${(1 / GUST_SIZE).toFixed(6)} - uWind.xy, 0.0 ).a;
	return smoothstep( 0.42, 0.95, g ) * uWind.z;
}
`;

const LIGHT_PARS = /* glsl */`
#define EMEEM_LIGHT
uniform sampler2D tNoise;
uniform sampler2D tBlock;
uniform vec4 uMatter;
uniform vec4 uCloud;
uniform vec4 uWind;
uniform vec2 uSlant;
uniform vec4 uPenumbra;
uniform vec3 uBlockAt;
// The sun as it would arrive here with nothing at all in the way. For flesh and
// sugar, which a shadow map calls dark on the side the light comes OUT of.
vec3 gSunOpen = vec3( 0.0 );
// What is between here and the sun that is not in the picture: a cloud, and in a
// wood the thousand crowns nobody placed. Both are looked up where the sunbeam
// through this point meets the ground, so a pool of light on the floor climbs
// the trunk that stands in it at the slant the sun really has.
float cloudAt( vec3 w ) {
	// Nobody looks it up on the smallest chips, but their sun has to pay for it too.
	if ( ! MATTER_ON ) return uMatter.w;
	vec2 p = w.xz - uSlant * w.y;
	float k = 1.0;
	if ( uMatter.y > 0.01 ) k = 1.0 - uMatter.y * smoothstep( 0.34, 0.84, textureLod( tNoise, p * uCloud.z - uCloud.xy, 0.0 ).b );
	if ( uCloud.w > 0.01 ) {
		vec2 c = textureLod( tNoise, p * 0.043 + sin( uWind.w * vec2( 0.31, 0.23 ) ) * 0.004, 0.0 ).ba;
		k *= 1.0 - uCloud.w * ( 1.0 - smoothstep( 0.40, 0.60, c.x * 0.42 + c.y * 0.58 ) );
	}
	return k;
}
`;

/**
 * Lambert's lighting, with the two things a photograph cannot carry: the sun's
 * own highlight and the sky's reflection. Roughness rules both.
 */
const MATTER_LAMBERT = /* glsl */`
#define MATTER
varying vec3 vViewPosition;
uniform sampler2D tLightA;
uniform sampler2D tLightB;
uniform vec3 uSkyL;
float gRough = 0.9;     // from the scan, then the rain
float gOcc = 1.0;       // from the scan: how much sky reaches this crack
float gShine = 1.0;     // 0 takes the whole effect away
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	if ( MATTER_ON && dotNL > 0.0 ) {
		// GGX with the geometry and Fresnel terms folded into one divide.
		vec3 h = normalize( directLight.direction + geometryViewDir );
		float nh = saturate( dot( geometryNormal, h ) ), lh = saturate( dot( directLight.direction, h ) );
		float a = max( gRough * gRough, 0.015 ), a2 = a * a;
		float d = nh * nh * ( a2 - 1.0 ) + 1.0;
		// Held down so that one pixel of wet grit is a glint and not a firefly.
		float s = min( a2 / ( d * d * max( lh * lh, 0.1 ) * ( a * 4.0 + 2.0 ) ), 24.0 );
		reflectedLight.directSpecular += irradiance * s * 0.04 * RECIPROCAL_PI * gShine * smoothstep( 0.0, 0.7, gOcc );
	}
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert
// How much of what is mirrored comes back, for a thing that is not metal.
float mirrored( float nv, float rough ) {
	vec4 r = rough * vec4( - 1.0, - 0.0275, - 0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, - 0.04 );
	float a = min( r.x * r.x, exp2( - 9.28 * nv ) ) * r.x + r.y;
	return 0.04 * ( - 1.04 * a + r.z ) + 1.04 * a + r.w;
}
vec3 skyLight( vec3 d, float rough ) {
	vec2 uv = vec2( atan( d.x, - d.z ) * 0.15915494 + 0.5, asin( clamp( d.y, - 1.0, 1.0 ) ) * 0.31830989 + 0.5 );
	float lod = 6.2 * pow( rough, 0.6 );
	vec3 c = textureLod( tLightA, uv, lod ).rgb;
	#ifdef USE_FOG
	if ( skyMix > 0.001 ) c = mix( c, textureLod( tLightB, uv, lod ).rgb, skyMix );
	#endif
	return c * uSkyL;
}
`;

const MATTER_SKY = /* glsl */`
	reflectedLight.indirectDiffuse *= gOcc;
	if ( MATTER_ON ) {
		vec3 mr = ( vec4( reflect( - geometryViewDir, geometryNormal ), 0.0 ) * viewMatrix ).xyz;
		// A mirror tipped toward the ground sees the ground, which is darker than any sky.
		float up = smoothstep( - 0.45, 0.12, mr.y );
		mr.y = abs( mr.y );
		reflectedLight.indirectSpecular += skyLight( normalize( mr ), gRough ) * mirrored( saturate( dot( geometryNormal, geometryViewDir ) ), gRough ) * gShine * gOcc * mix( 0.12, 1.0, up );
	}
`;

/** Turns a Lambert fragment shader into one that knows gRough, gOcc and gShine. */
export function giveMatter(frag) {
  return frag
    .replace('#include <lights_lambert_pars_fragment>', MATTER_LAMBERT)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${MATTER_SKY}`)
    .replace('reflectedLight.indirectDiffuse + totalEmissiveRadiance', 'reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance');
}

/**
 * A leaf is a filter, not a wall. What the sun puts in at the back comes out at
 * the front, yellower and more saturated than what bounces off, most of all when
 * you look toward the light. `gThin` is how much of a leaf this pixel is: 0 at
 * the woody middle of a crown or the root of a blade, 1 out at the tips.
 */
const LEAF_LAMBERT = /* glsl */`
varying vec3 vViewPosition;
float gThin = 1.0;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float nl = dot( geometryNormal, directLight.direction );
	reflectedLight.directDiffuse += saturate( nl * 0.62 + 0.38 ) * directLight.color * BRDF_Lambert( material.diffuseColor );
	if ( MATTER_ON ) {
		float into = pow( saturate( - dot( geometryViewDir, directLight.direction ) ), 4.0 );
		float thru = saturate( 0.50 - nl * 0.62 ) * 0.62 + into * 1.5;
		vec3 dye = sqrt( material.diffuseColor ) * vec3( 0.42, 0.50, 0.10 );
		reflectedLight.directDiffuse += directLight.color * dye * ( thru * gThin * RECIPROCAL_PI );
	}
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert
`;
export const giveLeaf = (frag) => frag.replace('#include <lights_lambert_pars_fragment>', LEAF_LAMBERT);

/**
 * Grain, for a surface close enough that its photograph has run out of pixels.
 * Bends the view-space `normal`; w is the world position, n the world normal.
 */
export const grain = (w, n, size, much) => /* glsl */`
	if ( MATTER_ON ) {
		float gd = length( ${w} - cameraPosition );
		if ( gd < 11.0 ) {
			vec3 an = abs( ${n} );
			vec3 gt, gb; vec2 gq;
			if ( an.y > max( an.x, an.z ) ) { gq = ${w}.xz; gt = vec3( 1.0, 0.0, 0.0 ); gb = vec3( 0.0, 0.0, 1.0 ); }
			else if ( an.x > an.z ) { gq = ${w}.zy; gt = vec3( 0.0, 0.0, 1.0 ); gb = vec3( 0.0, 1.0, 0.0 ); }
			else { gq = ${w}.xy; gt = vec3( 1.0, 0.0, 0.0 ); gb = vec3( 0.0, 1.0, 0.0 ); }
			vec2 gs = ( textureLod( tNoise, gq * ${size}, max( 0.0, log2( gd * ${size} * 0.34 ) ) ).rg - 0.5 ) * ${much} * ( 1.0 - smoothstep( 5.0, 11.0, gd ) );
			normal = normalize( normal - ( viewMatrix * vec4( gt * gs.x + gb * gs.y, 0.0 ) ).xyz );
			gRough = clamp( gRough + ( gs.x + gs.y ) * 0.25, 0.04, 1.0 );
		}
	}`;

/* ------------------------------------------------- three's own chunks */

/** Rewrites one line of a chunk; if three ever changes it, says so and leaves it alone. */
function rewrite(chunk, from, to) {
  const s = THREE.ShaderChunk[chunk];
  if (!s || !s.includes(from)) { console.warn(`matter: ${chunk} is not what it was`); return false; }
  THREE.ShaderChunk[chunk] = s.replace(from, to);
  return true;
}

// Every normal map in the game may be a packed one, so z is always rebuilt.
rewrite('normal_fragment_maps', 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', /* glsl */`vec4 mapT = texture2D( normalMap, vNormalMapUv );
	vec3 mapN = vec3( mapT.xy * 2.0 - 1.0, 0.0 );
	mapN.z = sqrt( max( 1.0 - dot( mapN.xy, mapN.xy ), 0.01 ) );
	#ifdef MATTER
		gRough = mapT.b; gOcc = mapT.a;
	#endif`);

if (rewrite('lights_pars_begin', 'uniform bool receiveShadow;', `uniform bool receiveShadow;\n${LIGHT_PARS}`)) {
  // The clouds pass over everything the sun lights, whoever wrote its material.
  rewrite('lights_fragment_begin', 'DirectionalLight directionalLight;', /* glsl */`DirectionalLight directionalLight;
	#ifdef USE_FOG
		float gCloud = cloudAt( vFogDir + cameraPosition );
	#else
		float gCloud = 1.0;
	#endif`);
  rewrite('lights_fragment_begin', 'directionalLight = directionalLights[ i ];', 'directionalLight = directionalLights[ i ];\n\t\tdirectionalLight.color *= gCloud;\n\t\tgSunOpen = directionalLight.color;');
}

/* ------------------------------------------------------- the sky as light */

/**
 * Reads a sky that is brighter than white. The picture holds a logarithm, eight
 * stops either side of the middle, so an ordinary image file can carry the sun.
 * Row 0 of the result is straight down, the way a texture wants it.
 */
function readLight(img) {
  const c = document.createElement('canvas');
  const W = c.width = img.width;
  const H = c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const s = x.getImageData(0, 0, W, H).data;
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = Math.pow(2, (i / 255 - 0.5) * 16);
  const px = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let i = 0; i < W; i++) {
      const a = (y * W + i) * 4;
      const b = ((H - 1 - y) * W + i) * 3;
      px[b] = lut[s[a]]; px[b + 1] = lut[s[a + 1]]; px[b + 2] = lut[s[a + 2]];
    }
  }
  return { W, H, px };
}

function halfTexture(L) {
  const n = L.W * L.H;
  const d = new Uint16Array(n * 4);
  const to = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < n; i++) {
    d[i * 4] = to(L.px[i * 3]); d[i * 4 + 1] = to(L.px[i * 3 + 1]); d[i * 4 + 2] = to(L.px[i * 3 + 2]); d[i * 4 + 3] = 15360;
  }
  return { data: d, width: L.W, height: L.H };
}

/** Half the size, weighed by how much sky a row really covers, and a little soft. */
function halve(L) {
  const W = Math.max(1, L.W >> 1);
  const H = Math.max(1, L.H >> 1);
  const px = new Float32Array(W * H * 3);
  const K = [1, 3, 3, 1];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0; let g = 0; let b = 0; let w = 0;
      for (let j = 0; j < 4; j++) {
        const sy = Math.max(0, Math.min(L.H - 1, y * 2 + j - 1));
        const wy = K[j] * Math.cos(((sy + 0.5) / L.H - 0.5) * Math.PI);
        for (let i = 0; i < 4; i++) {
          const sx = (x * 2 + i - 1 + L.W) % L.W;
          const k = wy * K[i];
          const a = (sy * L.W + sx) * 3;
          r += L.px[a] * k; g += L.px[a + 1] * k; b += L.px[a + 2] * k; w += k;
        }
      }
      const o = (y * W + x) * 3;
      px[o] = r / w; px[o + 1] = g / w; px[o + 2] = b / w;
    }
  }
  return { W, H, px };
}

/**
 * The photographer's sun was somewhere else. Ours is in one place in every
 * biome, so theirs is levelled off (when the picture is baked) and this one is
 * put in: a disc, and the glare round it that a broad reflection picks up.
 */
function paintSun(L, dir, disc, glare) {
  for (let y = 0; y < L.H; y++) {
    const el = ((y + 0.5) / L.H - 0.5) * Math.PI;
    for (let x = 0; x < L.W; x++) {
      const az = ((x + 0.5) / L.W - 0.5) * Math.PI * 2;
      const d = Math.sin(az) * Math.cos(el) * dir.x + Math.sin(el) * dir.y - Math.cos(az) * Math.cos(el) * dir.z;
      if (d < 0.7) continue;
      const a = Math.acos(Math.min(1, d)) * (180 / Math.PI);
      const v = disc * Math.max(0, Math.min(1, (3.4 - a) / 1.2)) + glare * Math.exp(-a / 7);
      const o = (y * L.W + x) * 3;
      L.px[o] += v; L.px[o + 1] += v * 0.93; L.px[o + 2] += v * 0.80;
    }
  }
}

/** How strong the sun stands in each sky. An overcast one only brightens. */
const SUN_IN = { forest: 0.7, mountain: 1, beach: 1, city: 0.3, dusk: 0.5, grey: 0.12 };

/**
 * From each sky's own HDR: `env` for the hand, the Protector and the sweets, and
 * `light`, a small one with ready-made blurs, for the reflections in the world.
 * @returns {{env:Object<string,THREE.Texture>, light:Object<string,THREE.Texture>, mean:Object<string,number>}}
 */
export function buildSkyLight(renderer, skies, sunDir) {
  const gen = new THREE.PMREMGenerator(renderer);
  const env = {};
  const light = {};
  const mean = {};
  for (const [name, s] of Object.entries(skies)) {
    const L = readLight(s.light.image);
    const k = SUN_IN[name] ?? 0.5;
    let m = 0;
    let w = 0;
    for (let y = 0; y < L.H; y++) {
      const c = Math.cos(((y + 0.5) / L.H - 0.5) * Math.PI);
      for (let x = 0; x < L.W; x++) { const o = (y * L.W + x) * 3; m += c * (0.2126 * L.px[o] + 0.7152 * L.px[o + 1] + 0.0722 * L.px[o + 2]); w += c; }
    }
    mean[name] = m / w;

    let small = halve(L);
    paintSun(small, sunDir, 0, 1.6 * k);
    const mips = [halfTexture(small)];
    while (small.W > 1 || small.H > 1) { small = halve(small); mips.push(halfTexture(small)); }
    const t = new THREE.DataTexture(mips[0].data, mips[0].width, mips[0].height, THREE.RGBAFormat, THREE.HalfFloatType);
    t.mipmaps = mips;
    t.generateMipmaps = false;
    t.wrapS = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    renderer.initTexture(t);
    light[name] = t;

    // three looks its panoramas up a quarter turn away from us.
    paintSun(L, sunDir, 26 * k, 3.4 * k);
    const T = { W: L.W, H: L.H, px: new Float32Array(L.px.length) };
    for (let y = 0; y < L.H; y++) {
      const r = y * L.W * 3;
      const q = (L.W / 4) * 3;
      T.px.set(L.px.subarray(r + q, r + L.W * 3), r);
      T.px.set(L.px.subarray(r, r + q), r + L.W * 3 - q);
    }
    const h = halfTexture(T);
    const e = new THREE.DataTexture(h.data, h.width, h.height, THREE.RGBAFormat, THREE.HalfFloatType);
    e.mapping = THREE.EquirectangularReflectionMapping;
    e.magFilter = e.minFilter = THREE.LinearFilter;
    e.needsUpdate = true;
    env[name] = gen.fromEquirectangular(e).texture;
    e.dispose();
    // The picture has done its work; give its memory back.
    s.light.dispose();
    s.light.source.data = null;
  }
  gen.dispose();
  return { env, light, mean };
}

/* ---------------------------------------------------------------- per frame */

/** @param {number} t seconds, @param {object} L look.js's answer, @param {number} tier 0..3 */
export function tickMatter(t, L, tier) {
  const M = MATTER;
  M.uMatter.value.x = tier;
  M.uMatter.value.y = tier > 0 ? L.cloud : 0;
  M.uMatter.value.z = tier < 2 ? 5 : tier < 3 ? 8 : 14;
  M.uMatter.value.w = 1 - 0.17 * (L.cloud + L.canopy);
  const c = M.uCloud.value;
  // Kept between 0 and 1: a phone that has been on for hours still has the bits.
  c.x = (WIND_DIR.x * CLOUD_SPEED * c.z * t) % 1;
  c.y = (WIND_DIR.y * CLOUD_SPEED * c.z * t) % 1;
  c.w = tier > 0 ? L.canopy : 0;
  const w = M.uWind.value;
  w.x = (WIND_DIR.x * GUST_SPEED * t / GUST_SIZE) % 1;
  w.y = (WIND_DIR.y * GUST_SPEED * t / GUST_SIZE) % 1;
  w.z = tier > 0 ? L.wind : 0;
  w.w = t % 1000;
  M.uSkyL.value.copy(L.skyL);
}

/** Where a gust is, for anything the CPU moves. The twin of gustAt() in WIND_PARS. */
export function gustAt(x, z) {
  const w = MATTER.uWind.value;
  const g = noiseAt(x / GUST_SIZE - w.x, z / GUST_SIZE - w.y, 3);
  const k = Math.max(0, Math.min(1, (g - 0.42) / 0.53));
  return k * k * (3 - 2 * k) * w.z;
}
