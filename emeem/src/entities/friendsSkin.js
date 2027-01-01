/**
 * entities/friendsSkin.js  -  what the three walkers are made of.
 *
 * ONE MATERIAL FOR EVERYTHING ON ALL OF THEM. Leather, knitwear, hair, skin
 * and rubber differ in only four numbers - which relief, how rough, how deep,
 * how creased - so those ride on the vertices and each person is one draw call.
 * It is a plain MeshStandardMaterial underneath, which is what puts them in the
 * same photographed light as the hand and the Protector.
 *
 * The relief is one texture array, painted into typed arrays at load. RG is the
 * SLOPE of the surface rather than a normal: slopes of different things can be
 * added together, so a crease in the cloth and the weave of the cloth are two
 * reads and one sum, with no tangents stored anywhere.
 *
 * THREE THINGS TAKE LIGHT IN THEIR OWN WAY, and the sun is worked out here for
 * each. Skin lets it in: red light travels furthest under it, so the edge of a
 * shadow on a cheek is soft and a little red, and an ear with the sun behind it
 * glows. Hair is a bundle of glass threads, so its shine is a band ACROSS the
 * strands and not a spot. Cloth is fuzz: it catches the light at its edges.
 */

export const LAYER = { SKIN: 0, QUILT: 1, GRAIN: 2, KNIT: 3, TWILL: 4, HAIR: 5, WEB: 6, FOLD: 7, CABLE: 8, RIB: 9, STITCH: 10, FRECKLE: 11 };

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
  [0.112, 0.086],   // one plaited cable, the gutter beside it, one full twist
  [0.021, 0.021],
  [0.036, 0.030],
  [0.074, 0.074],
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

  // A V of yarn, over and over: what knitting looks like from close to.
  const vee = (a, b) => { const x = a - Math.floor(a) - 0.5; return [Math.cos(TAU * (b + Math.abs(x) * 0.9)), Math.abs(x)]; };

  // THE CABLES. Two fat ropes of wool that take turns to pass over each other,
  // with a sunk gutter either side and a narrow twist down the middle of it.
  // Deep, and dark in the hollows, because from ten metres off that is all of it
  // there is to see.
  layer(LAYER.CABLE, (i, u, v) => {
    let h = 0, top = 0, side = 0;
    for (const s of [1, -1]) {
      const x = u - 0.5 - s * 0.118 * Math.cos(TAU * v), w = 0.165;
      const k = 1 - (x * x) / (w * w);
      if (k <= 0) continue;
      const z = Math.sqrt(k) * (0.74 + 0.34 * s * Math.sin(TAU * v));
      if (z > h) { h = z; side = s; top = x / w; }
    }
    const g = Math.min(u, 1 - u) / 0.052;                          // the thin twist, at the edge of the tile
    const chain = g < 1 ? Math.sqrt(1 - g * g) * (0.44 + 0.16 * Math.sin(TAU * (v * 3 + (u < 0.5 ? u : u - 1) * 6))) : 0;
    const [st, off] = side ? vee(top * 1.5 + 0.5, v * 13 + side * top * 0.55) : vee(u * 18, v * 13);
    const best = Math.max(h, chain);
    H[i] = 0.0088 * best + 0.00042 * st * (1 - off) + fine[i] * 0.0002;
    A[i] = (0.46 + 0.62 * Math.pow(best, 0.75)) * (0.93 + 0.07 * st) * (0.78 + 0.44 * marl[i]);
    R[i] = 0;
  });

  // Ribbing: two up, two down.
  layer(LAYER.RIB, (i, u, v) => {
    const c = Math.cos(TAU * u), [st] = vee(u * 4, v * 5);
    H[i] = 0.0023 * Math.max(-0.7, c) + 0.00022 * st;
    A[i] = (0.80 + 0.24 * c) * (0.96 + 0.05 * st) * (0.88 + 0.24 * marl[i]);
    R[i] = 0;
  });

  // Plain stitch, for the collar.
  layer(LAYER.STITCH, (i, u, v) => {
    const [st, off] = vee(u * 7, v * 7);
    H[i] = 0.00052 * st * (1 - off) - 0.0007 * off;
    A[i] = 1.05 - 0.24 * off + 0.06 * st;
    R[i] = 0;
  });

  // Skin that has been out in the sun: the same skin, and a scatter of freckles.
  const dots = new Float32Array(S * S), pick = rng(23);
  for (let n = 0; n < 52; n++) {
    const cx = pick() * S, cy = pick() * S, r = (0.0009 + 0.0011 * pick()) / TILE[LAYER.FRECKLE][0] * S, dark = 0.35 + 0.65 * pick();
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const px = Math.floor(cx) + x, py = Math.floor(cy) + y, d = Math.hypot(px + 0.5 - cx, (py + 0.5 - cy) * 1.15) / r;
      const at = ((py + S) & (S - 1)) * S + ((px + S) & (S - 1));
      dots[at] = Math.max(dots[at], dark * clamp01(1.35 - d));
    }
  }
  layer(LAYER.FRECKLE, (i) => {
    H[i] = fine[i] * 0.00035;
    A[i] = 0.975 + 0.05 * mid[i] - 0.34 * dots[i];
    R[i] = (fine[i] - 0.5) * 0.10;
  });
  return data;
}

const VERT_PARS = /* glsl */`
attribute vec4 aSurf;      // layer (and a fraction: see VERT_FRONT), roughness, relief depth, crease depth
attribute vec4 aLit;       // sky it sees, how much it shines by itself, how much it is flesh, how thin
varying vec4 vSurf;
varying vec4 vLit;
varying vec2 vMetres;
varying vec2 vTile;
`;
const VERT_BODY = /* glsl */`
#include <uv_vertex>
const vec2 TILES[ ${TILE.length} ] = vec2[ ${TILE.length} ]( ${TILE.map(([a, b]) => `vec2( ${(1 / a).toFixed(4)}, ${(1 / b).toFixed(4)} )`).join(', ')} );
vSurf = aSurf;
vLit = aLit;
vMetres = uv;
vTile = uv * TILES[ int( aSurf.x + 0.5 ) ];
`;
/** Some of it is painted on: a mouth lies on a face that is pulled about under it,
 *  so it is drawn where it is but counts as a centimetre or so nearer the lens. */
const VERT_FRONT = /* glsl */`
#include <project_vertex>
float front = ( aSurf.x - floor( aSurf.x + 0.5 ) ) * 0.1;
if ( front > 0.001 ) {
	vec4 nearer = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - front / max( - mvPosition.z, 0.2 ) ), 1.0 );
	gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}
`;
const FRAG_PARS = /* glsl */`
uniform sampler2DArray uRelief;
varying vec4 vSurf;
varying vec4 vLit;
varying vec2 vMetres;
varying vec2 vTile;
vec4 gRelief;
vec4 gFold;
vec3 gStrand;              // which way the hair runs, just here
float gHair;
float gCloth;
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
	float flesh = vLit.z;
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
	// Round the corner from the light: not at all on leather, a little on wool, a
	// good way on skin, and furthest in red.
	vec3 round_ = mix( vec3( 0.14 * gCloth ), vec3( 0.32, 0.14, 0.09 ), flesh );
	vec3 soft = saturate( ( vec3( nl ) + round_ ) / ( 1.0 + round_ ) );
	if ( gHair > 0.5 ) {
		float along = dot( gStrand, L );
		soft = vec3( mix( saturate( nl ), sqrt( max( 0.0, 1.0 - along * along ) ) * saturate( nl * 0.7 + 0.42 ), 0.55 ) );
		// Two bands of shine: a pale one off the outside of each strand, and a
		// wider one lower down, in the colour of the hair it has been through.
		vec3 H = normalize( L + geometryViewDir );
		float uneven = ( gRelief.b - 0.5 ) * 0.36;
		float a = dot( normalize( gStrand + geometryNormal * ( uneven - 0.05 ) ), H ), b = dot( normalize( gStrand + geometryNormal * ( uneven + 0.20 ) ), H );
		float there = saturate( nl * 1.4 + 0.30 );
		reflectedLight.directSpecular += light * there * ( vec3( 0.030, 0.024, 0.020 ) * pow( max( 0.0, 1.0 - a * a ), 46.0 )
			+ 0.34 * pow( max( 0.0, 1.0 - b * b ), 9.0 ) * material.diffuseContribution );
	} else {
		reflectedLight.directSpecular += saturate( nl ) * light * BRDF_GGX_Multiscatter( L, geometryViewDir, geometryNormal, material );
	}
	vec3 shine = soft * light;
	// Fuzz standing up off the wool, lit from the side.
	shine += gCloth * light * pow( 1.0 - nv, 3.0 ) * 0.55 * soft;
	reflectedLight.directDiffuse += shine * BRDF_Lambert( material.diffuseContribution );
	// And what comes straight through an ear.
	reflectedLight.directDiffuse += vLit.w * bare * ( 0.10 + 0.55 * saturate( - nl ) ) * vec3( 0.34, 0.052, 0.022 );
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

  const uniforms = { uRelief: { value: relief } };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 });
  material.name = 'friends';
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <uv_vertex>', VERT_BODY)
      .replace('#include <project_vertex>', VERT_FRONT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + FRAG_LIGHT)
      .replace('#include <color_fragment>', /* glsl */`
	#include <color_fragment>
	float stuff = floor( vSurf.x + 0.5 );
	gHair = stuff == ${LAYER.HAIR}.0 ? 1.0 : 0.0;
	gCloth = stuff == ${LAYER.HAIR}.0 || stuff == ${LAYER.FRECKLE}.0 || stuff < ${LAYER.KNIT}.0 ? 0.0 : 1.0;
	gRelief = texture( uRelief, vec3( vTile, stuff ) );
	gFold = texture( uRelief, vec3( vMetres * ${(1 / TILE[LAYER.FOLD][0]).toFixed(4)}, ${LAYER.FOLD}.0 ) );
	// What darkens skin darkens it toward brown, not toward grey.
	float tone = mix( 1.0, gRelief.b * 2.0, min( vSurf.z, 1.0 ) );
	diffuseColor.rgb *= pow( vec3( tone ), mix( vec3( 1.0 ), vec3( 0.65, 1.15, 1.45 ), vLit.z ) ) * mix( 1.0, gFold.b * 2.0, min( vSurf.w, 1.0 ) );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( vSurf.y + ( gRelief.a - 0.5 ) * min( vSurf.z, 1.0 ), 0.05, 1.0 );')
      .replace('#include <normal_fragment_maps>', /* glsl */`
	{
		vec2 slope = ( gRelief.rg * 2.0 - 1.0 ) * vSurf.z + ( gFold.rg * 2.0 - 1.0 ) * vSurf.w;
		mat2x3 axes = surfaceAxes( - vViewPosition, normal, vMetres );
		gStrand = normalize( axes[ 1 ] + vec3( 0.0, 1e-4, 0.0 ) );
		normal = normalize( normal - axes * slope );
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
		// The sky comes through an ear as well as the sun does.
		reflectedLight.indirectDiffuse *= 1.0 + vLit.w * vec3( 1.1, 0.12, 0.0 );
		// Scaled by the light that is there, so it never glows in the dark.
		reflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * vLit.y;
	}`);
  };
  material.customProgramCacheKey = () => 'friends';
  return { material, uniforms, relief };
}
