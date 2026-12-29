/**
 * entities/friendsSkin.js  -  what the two strollers are made of.
 *
 * ONE MATERIAL FOR EVERYTHING ON BOTH OF THEM. Leather, knitwear, hair, skin
 * and rubber differ in only four numbers - which relief, how rough, how deep,
 * how creased - so those ride on the vertices and each person is one draw call.
 * It is a plain MeshStandardMaterial underneath, which is what puts them in the
 * same photographed light as the hand and the Protector.
 *
 * The relief is one texture array, painted into typed arrays at load. RG is the
 * SLOPE of the surface rather than a normal: slopes of different things can be
 * added together, so a crease in the cloth and the weave of the cloth are two
 * reads and one sum, with no tangents stored anywhere.
 */

export const LAYER = { SKIN: 0, QUILT: 1, GRAIN: 2, KNIT: 3, TWILL: 4, HAIR: 5, WEB: 6, FOLD: 7 };

/** Metres covered by one repeat of each layer, across and along. */
const TILE = [
  [0.090, 0.090],
  [0.082, 0.100],   // the quilting: one diamond wide, one tall
  [0.110, 0.110],
  [0.050, 0.050],
  [0.026, 0.026],
  [0.080, 0.170],   // hair runs along v
  [0.036, 0.036],
  [0.420, 0.420],
];

const TAU = Math.PI * 2;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Small seeded generator: the same two people on every device, every visit. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tiling value noise, summed over octaves of [cells across, cells along, amplitude]. */
function noise(S, octaves, seed) {
  const out = new Float32Array(S * S);
  const R = rng(seed);
  let total = 0;
  for (const [cu, cv, amp] of octaves) {
    total += amp;
    const g = new Float32Array(cu * cv);
    for (let i = 0; i < g.length; i++) g[i] = R();
    // Which two cells each column falls between, and how far across: the same
    // for every row.
    const I = new Uint8Array(S), K = new Uint8Array(S), F = new Float32Array(S);
    for (let x = 0; x < S; x++) {
      const u = (x * cu) / S;
      I[x] = u; K[x] = (I[x] + 1) % cu;
      const f = u - I[x]; F[x] = f * f * (3 - 2 * f);
    }
    for (let y = 0, o = 0; y < S; y++) {
      const v = (y * cv) / S, j = v | 0, a = j * cu, b = ((j + 1) % cv) * cu;
      let fy = v - j; fy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < S; x++, o++) {
        const i = I[x], k = K[x], fx = F[x];
        const l = g[a + i] + (g[a + k] - g[a + i]) * fx, r = g[b + i] + (g[b + k] - g[b + i]) * fx;
        out[o] += (l + (r - l) * fy) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/**
 * Paints the eight layers. Heights are in METRES, so a slope of one is
 * forty-five degrees whatever the size of the tile.
 */
function paint(S) {
  const data = new Uint8Array(S * S * 4 * TILE.length);
  const H = new Float32Array(S * S);
  const A = new Float32Array(S * S);     // albedo, 1 = as given
  const R = new Float32Array(S * S);     // roughness, added

  const fine = noise(S, [[32, 32, 1], [64, 64, 0.8]], 11);
  const mid = noise(S, [[9, 9, 1], [19, 19, 0.6]], 12);
  const slow = noise(S, [[4, 4, 1], [8, 8, 0.5]], 13);

  const layer = (n, fn) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) fn(y * S + x, x / S, y / S);
    const ku = S / (2 * TILE[n][0]), kv = S / (2 * TILE[n][1]), last = S - 1;
    let o = n * S * S * 4;
    for (let y = 0, i = 0; y < S; y++) {
      const yo = y * S, yu = ((y + 1) & last) * S, yd = ((y + last) & last) * S;
      for (let x = 0; x < S; x++, i++, o += 4) {
        const gu = (H[yo + ((x + 1) & last)] - H[yo + ((x + last) & last)]) * ku, gv = (H[yu + x] - H[yd + x]) * kv;
        data[o] = 128 + 127 * (gu < -1 ? -1 : gu > 1 ? 1 : gu);
        data[o + 1] = 128 + 127 * (gv < -1 ? -1 : gv > 1 ? 1 : gv);
        data[o + 2] = 255 * clamp01(A[i] * 0.5);
        data[o + 3] = 255 * clamp01(0.5 + R[i]);
      }
    }
  };

  layer(LAYER.SKIN, (i) => {
    H[i] = fine[i] * 0.00035;
    A[i] = 0.955 + 0.09 * mid[i];
    R[i] = (fine[i] - 0.5) * 0.10;
  });

  layer(LAYER.QUILT, (i, u, v) => {
    // Two families of diagonals; the padding rises off every line of stitches.
    const a = Math.abs(u + v - Math.round(u + v)), b = Math.abs(u - v - Math.round(u - v));
    const pa = 1 - Math.exp(-a / 0.115), pb = 1 - Math.exp(-b / 0.115);
    // Thread pulls the leather into little puckers beside itself.
    const near = Math.exp(-Math.min(a, b) / 0.075);
    const s = a < b ? u - v : u + v;
    const pucker = Math.sin(TAU * s * 7 + 6 * mid[i]) * near;
    const d = Math.min(a, b);
    const thread = d < 0.022 && Math.abs(s * 8 - Math.round(s * 8)) < 0.30 ? 1 : 0;
    H[i] = 0.0165 * pa * pb + 0.00045 * pucker + thread * 0.0007 + fine[i] * 0.00035 + mid[i] * 0.0012;
    A[i] = (0.50 + 0.56 * Math.min(1, d / 0.10)) * (0.94 + 0.12 * slow[i]) + thread * 0.35;
    // Worn shiny on the crown of each diamond, dull down in the seams.
    R[i] = 0.16 * near - 0.05 * pa * pb + (mid[i] - 0.5) * 0.12;
  });

  layer(LAYER.GRAIN, (i) => {
    const crease = 1 - clamp01(Math.abs(mid[i] - 0.5) * 16);
    H[i] = slow[i] * 0.0035 - crease * 0.0004 + fine[i] * 0.0005;
    A[i] = 0.93 + 0.13 * slow[i] - 0.10 * crease;
    R[i] = (mid[i] - 0.5) * 0.14 + 0.06 * crease;
  });

  // Marl: pale and dark fibres spun into one yarn, so the flecks lie in rows.
  const marl = noise(S, [[20, 64, 1], [40, 128, 1.1]], 14);
  layer(LAYER.KNIT, (i, u, v) => {
    const cx = u * 14 - Math.floor(u * 14) - 0.5;
    const loop = v * 16 + Math.abs(cx) * 1.1;
    H[i] = 0.00042 * Math.cos(TAU * loop) * (1 - 1.5 * Math.abs(cx));
    A[i] = 0.62 + 0.76 * marl[i] - 0.10 * Math.abs(cx);
    R[i] = 0;
  });

  layer(LAYER.TWILL, (i, u, v) => {
    const w = Math.cos(TAU * (u * 10 + v * 10));
    H[i] = 0.00012 * w + fine[i] * 0.0002;
    A[i] = 0.98 + 0.045 * w + 0.12 * (slow[i] - 0.5) + 0.08 * (fine[i] - 0.5);
    R[i] = 0;
  });

  const strand = noise(S, [[40, 3, 1], [84, 5, 0.9], [17, 2, 0.8]], 15);
  layer(LAYER.HAIR, (i) => {
    H[i] = strand[i] * 0.0036;
    A[i] = 0.55 + 0.90 * strand[i];
    R[i] = (0.5 - strand[i]) * 0.3;
  });

  layer(LAYER.WEB, (i, u, v) => {
    const w = Math.cos(TAU * v * 9);
    H[i] = 0.00030 * w + 0.00012 * Math.cos(TAU * u * 14);
    A[i] = 0.95 + 0.07 * w;
    R[i] = 0;
  });

  // Creases. Cloth folds ACROSS the way it is pushed together, and every sleeve
  // and trouser leg here is pushed together lengthways: wide in u, short in v.
  const wx = noise(S, [[3, 3, 1], [6, 6, 0.5]], 16);
  const ridge = noise(S, [[3, 7, 1], [5, 13, 0.55]], 17);
  layer(LAYER.FOLD, (i) => {
    const x = i % S, y = (i / S) | 0;
    const yy = (y + Math.round((wx[i] - 0.5) * S * 0.30) + S) % S;
    const r = Math.abs(ridge[yy * S + x] - 0.5) * 2;
    // Soft-topped with a narrow valley: cloth rolls over and only nips in where
    // it turns back.
    H[i] = 0.017 * Math.sqrt(r + 0.05) + 0.022 * wx[i];
    A[i] = 0.92 + 0.12 * Math.min(1, r * 2.2);
    R[i] = 0;
  });
  return data;
}

const VERT_PARS = /* glsl */`
attribute vec4 aSurf;      // layer, roughness, relief depth, crease depth
attribute vec2 aLit;       // how much sky it sees, how much it shines by itself
varying vec4 vSurf;
varying vec2 vLit;
varying vec2 vMetres;
varying vec2 vTile;
`;
const VERT_BODY = /* glsl */`
#include <uv_vertex>
const vec2 TILES[ 8 ] = vec2[ 8 ]( ${TILE.map(([a, b]) => `vec2( ${(1 / a).toFixed(4)}, ${(1 / b).toFixed(4)} )`).join(', ')} );
vSurf = aSurf;
vLit = aLit;
vMetres = uv;
vTile = uv * TILES[ int( aSurf.x + 0.5 ) ];
`;
const FRAG_PARS = /* glsl */`
uniform sampler2DArray uRelief;
uniform float uFade;
varying vec4 vSurf;
varying vec2 vLit;
varying vec2 vMetres;
varying vec2 vTile;
vec4 gRelief;
vec4 gFold;
// Which way u and v run across the surface, from how they change on screen.
mat2x3 surfaceAxes( vec3 p, vec3 n, vec2 m ) {
	vec3 q0 = dFdx( p ), q1 = dFdy( p );
	vec2 s0 = dFdx( m ), s1 = dFdy( m );
	vec3 a = cross( q1, n ), b = cross( n, q0 );
	vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
	float k = max( dot( T, T ), dot( B, B ) );
	k = k > 0.0 ? inversesqrt( k ) : 0.0;
	return mat2x3( T * k, B * k );
}
`;

/**
 * @param {object} THREE
 * @param {object} [renderer] uploads the texture now rather than on first sight
 */
export function createFriendsMaterial(THREE, renderer) {
  const S = 128;
  const relief = new THREE.DataArrayTexture(paint(S), S, S, TILE.length);
  relief.format = THREE.RGBAFormat;
  relief.type = THREE.UnsignedByteType;
  relief.wrapS = relief.wrapT = THREE.RepeatWrapping;
  relief.magFilter = THREE.LinearFilter;
  relief.minFilter = THREE.LinearMipmapLinearFilter;
  relief.generateMipmaps = true;
  relief.anisotropy = 4;
  relief.needsUpdate = true;
  if (renderer && renderer.initTexture) renderer.initTexture(relief);

  const uniforms = { uRelief: { value: relief }, uFade: { value: 1 } };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 });
  material.name = 'friends';
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <uv_vertex>', VERT_BODY);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <clipping_planes_fragment>', /* glsl */`
	#include <clipping_planes_fragment>
	// They dissolve in and out rather than turning transparent: no sorting, no
	// second pass, and at the distance it happens the grain is under a pixel.
	if ( uFade < 0.995 && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) >= uFade ) discard;`)
      .replace('#include <color_fragment>', /* glsl */`
	#include <color_fragment>
	gRelief = texture( uRelief, vec3( vTile, floor( vSurf.x + 0.5 ) ) );
	gFold = texture( uRelief, vec3( vMetres * ${(1 / TILE[LAYER.FOLD][0]).toFixed(4)}, ${LAYER.FOLD}.0 ) );
	diffuseColor.rgb *= mix( 1.0, gRelief.b * 2.0, min( vSurf.z, 1.0 ) ) * mix( 1.0, gFold.b * 2.0, min( vSurf.w, 1.0 ) );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( vSurf.y + ( gRelief.a - 0.5 ) * min( vSurf.z, 1.0 ), 0.05, 1.0 );')
      .replace('#include <normal_fragment_maps>', /* glsl */`
	{
		vec2 slope = ( gRelief.rg * 2.0 - 1.0 ) * vSurf.z + ( gFold.rg * 2.0 - 1.0 ) * vSurf.w;
		normal = normalize( normal - surfaceAxes( - vViewPosition, normal, vMetres ) * slope );
	}`)
      .replace('#include <aomap_fragment>', /* glsl */`
	{
		float nv = saturate( dot( normal, normalize( vViewPosition ) ) );
		// Fuzz: cloth, hair and cheeks all catch a little light at the edge, and
		// it is what lifts a dark jacket off a dark wood behind it.
		float rim = pow( 1.0 - nv, 3.0 ) * smoothstep( 0.30, 0.62, vSurf.y );
		reflectedLight.indirectDiffuse *= vLit.x * ( 1.0 + 0.9 * rim );
		reflectedLight.indirectSpecular *= vLit.x;
		reflectedLight.directDiffuse *= mix( 1.0, vLit.x, 0.4 );
		// Scaled by the light that is there, so it never glows in the dark.
		reflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * vLit.y;
	}`);
  };
  material.customProgramCacheKey = () => 'friends';
  return { material, uniforms, relief };
}
