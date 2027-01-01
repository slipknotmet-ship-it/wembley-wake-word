/**
 * entities/friendsSkin.js  -  what the three walkers are made of.
 *
 * ONE PROGRAM FOR EVERYTHING ON ALL OF THEM. Wool, nylon, hair, skin and an eye
 * differ in a few numbers, and those ride on the vertices, so each person is one
 * draw call. It is a plain MeshStandardMaterial underneath, which is what puts
 * them in the same photographed light as the hand and the Protector.
 *
 * Each has two sheets, baked by tools/bake-people.py: colour, and the slope of
 * the surface with how much sky it sees. A sheet has a texel every millimetre or
 * two; the threads of the cloth and the pores of the skin are finer than that and
 * come from a small tiling array painted here at load. Both are kept as SLOPES and
 * not as normals, because slopes can be added: two reads, one sum, and no tangents
 * to download. (Only hair needs to know which way it runs; friendsBody.js works
 * that out from the strips themselves as it unpacks them.)
 *
 * THREE THINGS TAKE LIGHT IN THEIR OWN WAY, and the sun is worked out here for
 * each. Skin lets it in: red light travels furthest under it, so the edge of a
 * shadow on a cheek is soft and a little red, and an ear with the sun behind it
 * glows. Hair is a bundle of glass threads, so its shine is a band ACROSS the
 * strands and not a spot. Cloth is fuzz: it catches the light at its edges.
 */

import { LAYER, bodyOf, madeOf } from './friendsBody.js';

/** Metres covered by one repeat of each layer, across and along. */
const TILE = [
  [0.022, 0.022], [0.060, 0.060], [0.016, 0.016], [0.034, 0.034], [0.034, 0.034], [0.020, 0.020],
  [0.040, 0.170], [0.034, 0.034], [0.060, 0.060], [0.022, 0.022], [1, 1], [0.02, 0.02],
];

const TAU = Math.PI * 2;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Small seeded generator: the same three people on every device, every run. */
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
 * Paints the layers. Heights are in METRES, so a slope of one is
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

  // Pores: small pits with a little plump skin between them, never in rows.
  const pits = new Float32Array(S * S).fill(1), pick = rng(23);
  for (let n = 0; n < 420; n++) {
    const cx = pick() * S, cy = pick() * S, r = (0.00022 + 0.00020 * pick()) / TILE[0][0] * S, k = Math.ceil(r * 1.6);
    for (let y = -k; y <= k; y++) for (let x = -k; x <= k; x++) {
      const at = ((Math.floor(cy) + y + S) & (S - 1)) * S + ((Math.floor(cx) + x + S) & (S - 1)), d = Math.hypot(x + 0.5 - (cx % 1), y + 0.5 - (cy % 1)) / r;
      pits[at] = Math.min(pits[at], clamp01(d * 0.8));
    }
  }
  layer(LAYER.SKIN, (i) => {
    H[i] = 0.00005 * pits[i] + fine[i] * 0.00008 + mid[i] * 0.00006;
    A[i] = 0.97 + 0.02 * pits[i] + 0.03 * mid[i];
    R[i] = (1 - pits[i]) * 0.16 + (fine[i] - 0.5) * 0.14;
  });

  // Nylon: nearly flat, faintly ribbed by the weave, puckered where it likes.
  layer(LAYER.QUILT, (i, u, v) => {
    const w = Math.cos(TAU * u * 30) * Math.cos(TAU * v * 30);
    H[i] = slow[i] * 0.0026 + mid[i] * 0.0011 + 0.00002 * w;
    A[i] = 0.95 + 0.08 * slow[i] + 0.02 * w;
    R[i] = (mid[i] - 0.5) * 0.16;
  });

  layer(LAYER.WEAVE, (i, u, v) => {
    const w = Math.cos(TAU * u * 9), t = Math.cos(TAU * v * 12), over = (Math.floor(u * 18) + Math.floor(v * 24)) & 1;
    H[i] = 0.00013 * (over ? Math.abs(w) : Math.abs(t)) + fine[i] * 0.00005;
    A[i] = 0.90 + 0.10 * (over ? Math.abs(w) : Math.abs(t)) + 0.08 * (fine[i] - 0.5);
    R[i] = 0;
  });

  const marl = noise(S, [[20, 64, 1], [40, 128, 1.1]], 14);
  // A V of yarn, over and over: what knitting looks like from close to.
  const vee = (a, b) => { const x = a - Math.floor(a) - 0.5; return [Math.cos(TAU * (b + Math.abs(x) * 0.9)), Math.abs(x)]; };
  const knit = (wide, tall, deep) => (i, u, v) => {
    const [st, off] = vee(u * wide, v * tall), yarn = Math.cos(TAU * (u * wide * 4 + v * tall * 2));
    H[i] = deep * (st * (1 - off) - 1.5 * off) + deep * 0.12 * yarn + fine[i] * 0.00022;
    A[i] = (1.04 - 0.34 * off + 0.10 * st) * (0.84 + 0.32 * marl[i]);
    R[i] = 0;
  };
  layer(LAYER.CABLE, knit(5, 5, 0.0007));
  layer(LAYER.RIB, knit(5, 5, 0.0006));
  layer(LAYER.KNIT, knit(6, 6, 0.0006));

  layer(LAYER.TWILL, (i, u, v) => {
    const w = Math.cos(TAU * (u * 14 + v * 14));
    H[i] = 0.00010 * w + fine[i] * 0.00012;
    A[i] = 0.97 + 0.06 * w + 0.10 * (slow[i] - 0.5) + 0.10 * (fine[i] - 0.5);
    R[i] = 0;
  });

  const strand = noise(S, [[40, 3, 1], [84, 5, 0.9], [17, 2, 0.8]], 15);
  layer(LAYER.HAIR, (i) => { H[i] = strand[i] * 0.0006; A[i] = 0.72 + 0.56 * strand[i]; R[i] = (0.5 - strand[i]) * 0.3; });

  layer(LAYER.LEATHER, (i) => {
    const crease = 1 - clamp01(Math.abs(mid[i] - 0.5) * 16);
    H[i] = slow[i] * 0.0012 - crease * 0.00025 + fine[i] * 0.0003;
    A[i] = 0.95 + 0.10 * slow[i] - 0.10 * crease;
    R[i] = (mid[i] - 0.5) * 0.14 + 0.06 * crease;
  });

  // Plain heavy cotton: threads over and under, some of them thicker.
  const slub = noise(S, [[6, 32, 1], [32, 6, 1]], 18);
  layer(LAYER.CANVAS, (i, u, v) => {
    const a = Math.cos(TAU * u * 16), b = Math.cos(TAU * v * 16);
    H[i] = 0.00009 * a * b + 0.00010 * slub[i] + fine[i] * 0.00006;
    A[i] = 0.93 + 0.06 * a * b + 0.16 * (slub[i] - 0.5) + 0.06 * fine[i];
    R[i] = 0;
  });

  layer(LAYER.EYE, (i) => { H[i] = 0; A[i] = 1; R[i] = 0; });
  layer(LAYER.MOUTH, (i) => { H[i] = fine[i] * 0.0002; A[i] = 0.95 + 0.1 * mid[i]; R[i] = 0; });
  return data;
}

const VERT_PARS = /* glsl */`
attribute vec2 aFab;       // where on the cloth, a quarter of it in metres
attribute vec4 aSurf;      // layer, roughness, how much of the fine relief, how much it is flesh
attribute vec4 aAux;       // sky it sees, how far along its strand, how thin it is
attribute vec4 aFace0;     // a smile, a mouth open, eyes shut, a fright: where each takes this point (or, of hair, the way it runs)
attribute vec4 aFace1;
attribute vec4 aFace2;
attribute vec4 aFace3;
uniform vec4 uFace;
uniform vec4 uFaceSize;
varying vec4 vSurf;
varying vec3 vAux;
varying vec3 vStrand;
varying vec2 vSheet;
varying vec2 vMetres;
varying vec2 vTile;
`;
const VERT_NORMAL = /* glsl */`
#include <beginnormal_vertex>
// A lifted cheek is lit from a different side as well as being somewhere else.
objectNormal.xy += uFace.x * vec2( aFace0.w, aFace1.w ) + uFace.y * vec2( aFace2.w, aFace3.w );
`;
const VERT_BODY = /* glsl */`
#include <begin_vertex>
bool hair = floor( aSurf.x * 255.0 + 0.5 ) == ${LAYER.HAIR}.0 && aSurf.w < 0.5;      // lashes are both, and move with the lid
vStrand = vec3( 0.0 );
#ifdef USE_SKINNING
	if ( hair ) vStrand = normalMatrix * ( skinMatrix * vec4( aFace0.xyz, 0.0 ) ).xyz;
#endif
if ( ! hair ) transformed += uFace.x * uFaceSize.x * aFace0.xyz + uFace.y * uFaceSize.y * aFace1.xyz + uFace.z * uFaceSize.z * aFace2.xyz + uFace.w * uFaceSize.w * aFace3.xyz;
const vec2 TILES[ ${TILE.length} ] = vec2[ ${TILE.length} ]( ${TILE.map(([a, b]) => `vec2( ${(1 / a).toFixed(4)}, ${(1 / b).toFixed(4)} )`).join(', ')} );
vSurf = vec4( floor( aSurf.x * 255.0 + 0.5 ), aSurf.y, aSurf.z * 1.275, aSurf.w );
vAux = aAux.xyz;
vSheet = uv;
vMetres = aFab * 4.0;
vTile = vMetres * TILES[ int( vSurf.x ) ];
`;
const FRAG_PARS = /* glsl */`
uniform sampler2DArray uRelief;
uniform sampler2D uColour;
uniform sampler2D uSlope;
uniform vec4 uEye;         // where the iris is on the sheet, and how big
varying vec4 vSurf;
varying vec3 vAux;
varying vec3 vStrand;
varying vec2 vSheet;
varying vec2 vMetres;
varying vec2 vTile;
vec4 gRelief;
vec3 gSlope;
vec3 gStrand;              // which way the hair runs, just here
float gHair;
float gCloth;
float gEye;
float gGloss;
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

/** Takes the place of three's own answer to "a light shines on this". */
const FRAG_LIGHT = /* glsl */`
#undef RE_Direct
#define RE_Direct RE_Direct_Walker
void RE_Direct_Walker( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 L = directLight.direction;
	float nl = dot( geometryNormal, L ), nv = saturate( dot( geometryNormal, geometryViewDir ) );
	float flesh = vSurf.w;
	vec3 light = directLight.color, bare = light;
	#if NUM_DIR_LIGHTS > 0
		// How much of the sun got past whatever is in the way, told apart from how
		// bright it is: at the edge of a shadow on skin the red gets furthest in.
		if ( dot( L, directionalLights[ 0 ].direction ) > 0.999 ) {
			bare = directionalLights[ 0 ].color;
			float past = saturate( light.g / max( bare.g, 1e-4 ) );
			light = bare * mix( vec3( past ), pow( vec3( past ), vec3( 0.62, 1.05, 1.20 ) ), flesh );
		}
	#endif
	// Round the corner from the light: not at all on nylon, a little on wool, a
	// good way on skin, and furthest in red.
	vec3 round_ = mix( vec3( 0.14 * gCloth ), vec3( 0.27, 0.13, 0.09 ), flesh );
	vec3 soft = saturate( ( vec3( nl ) + round_ ) / ( 1.0 + round_ ) );
	if ( gHair > 0.5 ) {
		float along = dot( gStrand, L );
		soft = vec3( mix( saturate( nl ), sqrt( max( 0.0, 1.0 - along * along ) ) * saturate( nl * 0.65 + 0.45 ), 0.6 ) );
		// Two bands of shine: a pale one off the outside of each strand, and a
		// wider one lower down, in the colour of the hair it has been through.
		vec3 H = normalize( L + geometryViewDir );
		float uneven = ( gRelief.b - 0.5 ) * 0.44;
		float a = dot( normalize( gStrand + geometryNormal * ( uneven - 0.07 ) ), H ), b = dot( normalize( gStrand + geometryNormal * ( uneven + 0.17 ) ), H );
		float there = saturate( nl * 1.4 + 0.30 ) * mix( 0.35, 1.0, vAux.x );
		reflectedLight.directSpecular += light * there * ( vec3( 0.052, 0.045, 0.038 ) * gRelief.b * pow( max( 0.0, 1.0 - a * a ), 60.0 )
			+ 0.32 * pow( max( 0.0, 1.0 - b * b ), 14.0 ) * material.diffuseContribution );
		// Held up against the sun it is lit from behind and through.
		reflectedLight.directDiffuse += light * material.diffuseContribution * 0.16 * pow( saturate( - dot( geometryViewDir, L ) ), 4.0 );
	} else {
		reflectedLight.directSpecular += saturate( nl ) * light * BRDF_GGX_Multiscatter( L, geometryViewDir, geometryNormal, material );
	}
	vec3 shine = soft * light;
	// Fuzz standing up off the wool, lit from the side.
	shine += gCloth * light * pow( 1.0 - nv, 3.0 ) * 0.40 * soft;
	reflectedLight.directDiffuse += shine * BRDF_Lambert( material.diffuseContribution );
	// And what comes straight through an ear.
	reflectedLight.directDiffuse += vAux.z * flesh * bare * ( 0.06 + 0.50 * saturate( - nl ) ) * vec3( 0.34, 0.052, 0.022 );
}
`;

let relief = null;

/**
 * A material for each of them: one program, their own two sheets.
 * @param {object} THREE
 * @param {object} [renderer] uploads the texture now rather than on first sight
 */
export function createFriendsMaterial(THREE, renderer) {
  if (!relief) {
    const S = bodyOf('grownup')?.detail > 0.6 ? 256 : 128;
    relief = new THREE.DataArrayTexture(paint(S), S, S, TILE.length);
    relief.format = THREE.RGBAFormat;
    relief.type = THREE.UnsignedByteType;
    relief.wrapS = relief.wrapT = THREE.RepeatWrapping;
    relief.magFilter = THREE.LinearFilter;
    relief.minFilter = THREE.LinearMipmapLinearFilter;
    relief.generateMipmaps = true;
    relief.anisotropy = 4;
    relief.needsUpdate = true;
    if (renderer && renderer.initTexture) renderer.initTexture(relief);
  }
  const material = {};
  for (const kind of ['grownup', 'redhead', 'kid']) {
    const body = bodyOf(kind), made = madeOf(kind);
    const uniforms = {
      uRelief: { value: relief }, uColour: { value: body && body.colour }, uSlope: { value: body && body.slope },
      uFace: { value: new THREE.Vector4() }, uFaceSize: { value: new THREE.Vector4().fromArray(made.shapes) }, uEye: { value: new THREE.Vector4().fromArray(made.iris) },
    };
    // Hair and the open front of a jacket are seen from both sides.
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide, shadowSide: THREE.BackSide, alphaToCoverage: true });
    m.name = 'friends';
    m.userData.face = uniforms.uFace.value;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT_PARS)
        .replace('#include <beginnormal_vertex>', VERT_NORMAL)
        .replace('#include <begin_vertex>', VERT_BODY);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
        .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + FRAG_LIGHT)
        .replace('#include <color_fragment>', /* glsl */`
	float stuff = floor( vSurf.x + 0.5 );
	gHair = stuff == ${LAYER.HAIR}.0 ? 1.0 : 0.0;
	gEye = stuff == ${LAYER.EYE}.0 ? 1.0 : 0.0;
	gCloth = stuff == ${LAYER.WEAVE}.0 || stuff == ${LAYER.TWILL}.0 || stuff == ${LAYER.CANVAS}.0 ? 0.6 : stuff == ${LAYER.KNIT}.0 || stuff == ${LAYER.CABLE}.0 || stuff == ${LAYER.RIB}.0 ? 1.0 : 0.0;
	vec4 sheet = texture2D( uColour, vSheet );
	gSlope = texture2D( uSlope, vSheet ).xyz;
	gRelief = texture( uRelief, vec3( vTile, stuff ) );
	gGloss = 0.0;
	float there = 1.0;
	if ( gHair > 0.5 ) {
		// Each smaller copy of a sheet of strands has less in it, and hair would go
		// thin with distance: so the further off, the less it takes to count.
		vec2 px = vSheet * vec2( textureSize( uColour, 0 ) );
		float away = max( 0.0, 0.5 * log2( max( dot( dFdx( px ), dFdx( px ) ), dot( dFdy( px ), dFdy( px ) ) ) ) );
		there = sheet.a * ( 1.0 + 0.30 * away );
		// A strip seen from its edge is a wire. So it thins out as it turns.
		vec3 flat_ = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
		there *= smoothstep( 0.04, 0.24, abs( dot( flat_, normalize( vViewPosition ) ) ) );
		there = smoothstep( 0.30, 0.30 + max( fwidth( there ), 0.05 ), there );
		if ( there < 0.5 / 255.0 ) discard;
		// Dark at the root, where it is thick and no light gets down to it.
		sheet.rgb *= mix( 0.76, 1.0, smoothstep( 0.0, 0.07, vAux.y ) );
	} else gGloss = vSurf.w * ( sheet.a * 2.0 - 1.0 );
	if ( gEye > 0.5 ) {
		// The lid and its lashes throw a shadow on the top of the eye. Without it
		// anybody looks astonished, or made of glass.
		vec2 d = ( vSheet - uEye.xy ) / uEye.zw;
		sheet.rgb *= 1.0 - 0.55 * smoothstep( 0.15, 1.35, - d.y ) - 0.22 * smoothstep( 1.3, 2.6, length( d ) );
	}
	diffuseColor = vec4( sheet.rgb, there );
	// What darkens skin darkens it toward brown, not toward grey.
	float tone = mix( 1.0, gRelief.b * 2.0, min( vSurf.z, 1.0 ) );
	diffuseColor.rgb *= pow( vec3( tone ), mix( vec3( 1.0 ), vec3( 0.65, 1.15, 1.45 ), vSurf.w ) );`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( vSurf.y + ( gRelief.a - 0.5 ) * min( vSurf.z, 1.0 ) - 0.26 * gGloss, 0.06, 1.0 );')
        .replace('#include <normal_fragment_maps>', /* glsl */`
	{
		vec3 eye = normalize( vViewPosition );
		mat2x3 axes = surfaceAxes( - vViewPosition, normal, vSheet * vec2( 2.0, 1.0 ) );
		if ( gHair > 0.5 ) {
			// A strip of hair has no back: it is lit as the head under it is.
			normal = normalize( vNormal );
			float away = dot( normal, eye );
			if ( away < 0.1 ) normal = normalize( normal + eye * ( 0.1 - away ) );
			gStrand = normalize( vStrand + vec3( 0.0, 1e-4, 0.0 ) );
		}
		vec2 slope = ( gSlope.xy * 2.0 - 1.0 ) * ( 1.0 - gEye );
		vec3 n = normal + axes * slope;
		if ( vSurf.z > 0.02 && gHair < 0.5 ) n -= surfaceAxes( - vViewPosition, normal, vMetres ) * ( ( gRelief.rg * 2.0 - 1.0 ) * vSurf.z );
		if ( gEye > 0.5 ) {
			// The clear dome over the iris, which is what catches the light.
			vec2 d = ( vSheet - uEye.xy ) / uEye.zw;
			n += axes * ( d * 0.34 * smoothstep( 1.25, 0.8, length( d ) ) );
		}
		normal = normalize( n );
	}`)
        .replace('#include <aomap_fragment>', /* glsl */`
	{
		float nv = saturate( dot( normal, normalize( vViewPosition ) ) );
		float sky = gHair + gEye > 0.5 ? vAux.x : gSlope.z;
		// Fuzz: cloth, hair and cheeks all catch a little light at the edge, and
		// it is what lifts a dark jacket off a dark wood behind it.
		float rim = pow( 1.0 - nv, 3.0 ) * smoothstep( 0.30, 0.62, vSurf.y );
		// In a crease of skin the light that gets in has been through skin.
		vec3 deep = mix( vec3( sky ), pow( vec3( sky ), vec3( 0.86, 1.0, 1.05 ) ), vSurf.w );
		reflectedLight.indirectDiffuse *= deep * ( 1.0 + 0.7 * rim );
		reflectedLight.indirectSpecular *= sky * mix( 1.0, sky, 0.5 );
		reflectedLight.directDiffuse *= mix( vec3( 1.0 ), deep, 0.45 );
		reflectedLight.directSpecular *= mix( 1.0, sky, 0.7 );
		if ( gEye > 0.5 ) {
			// The bright piece of sky behind whoever is looking, in the wet of the eye.
			// The sun is hardly ever in the right place for it, and without it nobody is at home.
			float glint = smoothstep( 0.965, 0.985, dot( reflect( - normalize( vViewPosition ), normal ), normalize( vec3( -0.34, 0.50, 0.80 ) ) ) );
			reflectedLight.indirectSpecular += glint * 2.0 * sky * reflectedLight.indirectDiffuse / max( diffuseColor.rgb, vec3( 0.002 ) );
		}
		// The sky comes through an ear as well as the sun does.
		reflectedLight.indirectDiffuse *= 1.0 + vAux.z * vSurf.w * vec3( 0.9, 0.10, 0.0 );
	}`);
    };
    m.customProgramCacheKey = () => 'friends';
    material[kind] = m;
  }
  return { material, relief };
}
