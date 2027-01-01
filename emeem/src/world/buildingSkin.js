import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { giveMatter, grain } from '../engine/matter.js';
import { seeThrough } from '../engine/see.js';
import { FIELD } from './ground.js';
import { KINDS } from './buildingStyles.js';
import { C } from './buildingKit.js';

/**
 * world/buildingSkin.js - ONE material for every house in the city.
 *
 * Brick, stone, plaster, iron, glass, awnings, lamps and the rooms behind the
 * windows are all drawn by it, so a whole house is one draw. What a vertex is made
 * of is written in the vertex (buildingKit.js); what colour that is on THIS house
 * comes from a small table, one row per livery, that the instance points into. An
 * instance carries three numbers where its colour would go: the row, a seed, and how
 * many storeys to leave out. Nothing else may carry them: the mirror swaps a near
 * shape for its far one and takes only what belongs to the instance along.
 *
 * THE ROOMS are not there. Behind each pane the shader works out where the line of
 * sight would meet the walls, floor and ceiling of a box, and paints them: pictures of
 * furniture on the back wall, curtains just behind the glass, a lamp that is on or
 * not. They slide against the window as you walk by, as rooms do.
 */

/** Metres one repeat of each tiling surface covers, in the order of WALLS in tools/bake-city.py. */
const SIZES = [2.0, 2.0, 1.9, 2.0, 3.0, 2.0, 1.8, 1.5, 2.7, 2.0, 2.6, 3.0, 3.0, 1.3];
export const WALL_FILES = ['red', 'stock', 'dark', 'pale', 'ashlar', 'plaster', 'peel', 'patch', 'concrete', 'metal', 'tiles', 'slate', 'block', 'glazed'];

/* ----------------------------------------------------------- the textures */

/**
 * @param {{image:Function, renderer:THREE.WebGLRenderer, max:number, anisotropy:number}} o
 *   image(path, fallback, cap): what assets.js loads a picture with
 */
export async function loadCity({ image, renderer, max, anisotropy }) {
  // Two arrays of fourteen: at full size they weigh 150 MB, which a computer has to
  // spare and a phone has not. At half size a texel is four millimetres.
  const size = max >= 2048 && matchMedia('(hover: hover) and (pointer: fine)').matches ? 1024 : Math.min(512, max / 2);
  const array = async (suffix, px, srgb, fallback) => {
    const c = document.createElement('canvas');
    c.width = c.height = px;
    const x = c.getContext('2d', { willReadFrequently: true });
    const data = new Uint8Array(px * px * 4 * WALL_FILES.length);
    await Promise.all(WALL_FILES.map(async (n, i) => {
      const img = await image(`city/${n}_${suffix}.webp`, fallback, px);
      x.globalCompositeOperation = 'copy';       // these keep something in their alpha
      x.drawImage(img, 0, 0, px, px);
      data.set(x.getImageData(0, 0, px, px).data, i * px * px * 4);
    }));
    const t = new THREE.DataArrayTexture(data, px, px, WALL_FILES.length);
    t.format = THREE.RGBAFormat;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    renderer.initTexture(t);
    t.source.data.data = null;      // it lives on the graphics chip now
    return t;
  };
  const sheet = async (path, srgb, fallback) => {
    const img = await image(path, fallback, Math.min(2048, max * 2));
    const t = new THREE.Texture(img);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    renderer.initTexture(t);
    t.source.data = { width: img.width, height: img.height };
    return t;
  };
  const FLAT = [128, 128, 205, 1];
  const [wallD, wallN, bitsD, bitsN] = await Promise.all([
    array('d', size, true, [137, 137, 137]), array('n', Math.min(512, size), false, FLAT),
    sheet('city/bits_d.webp', true, [110, 105, 100, 1]), sheet('city/bits_n.webp', false, FLAT),
  ]);
  return { wallD, wallN, bitsD, bitsN };
}

/* ------------------------------------------------------------ the liveries */

const IRON = 0x1b1d1f;
/**
 * What each kind comes in. [surface, colour] for what is wall, a colour for the rest:
 * wall, base, trim, frame, door, iron, accent, roof, party wall. Paint is matt and
 * greyed by weather; a colour as it stands in the tin would look like a toy.
 */
const LIVERIES = {
  tenement: [
    { wall: [0, 0xa0583f], base: [2, 0x54352c], trim: [4, 0xc4b296], frame: 0x2a2f2b, door: 0x1f3a2c, accent: 0x7c2a22, roof: 0x3f4a44, party: [0, 0x8a5342] },
    { wall: [0, 0x8e5440], base: [4, 0xa39276], trim: [4, 0xb3a283], frame: 0xd8d2c2, door: 0x23344a, accent: 0x274a63, roof: 0x5b2f28, party: [7, 0xa08878] },
    { wall: [1, 0xb98f5c], base: [2, 0x4e3a30], trim: [4, 0x9a7f62], frame: 0x3a2a22, door: 0x4a1f1c, accent: 0x2f4a38, roof: 0x3a332c, party: [0, 0x92523f] },
    { wall: [2, 0x7c5546], base: [2, 0x4a3630], trim: [8, 0xb4ab9c], frame: 0xc9c2b0, door: 0x2c2c30, accent: 0xa27a2c, roof: 0x2f3b40, party: [0, 0x7a5040] },
  ],
  boulevard: [
    { wall: [4, 0xd6c5a2], base: [12, 0xc3b190], trim: [5, 0xdccdac], frame: 0xe2dccc, door: 0x1f3d35, accent: 0x8c2f28, roof: 0x5d6670, party: [4, 0xc2b18f] },
    { wall: [4, 0xcfc4b2], base: [12, 0xb8ad9a], trim: [5, 0xd6ccba], frame: 0xb9bcb6, door: 0x2b3a52, accent: 0x274d3c, roof: 0x4c545e, party: [4, 0xb9ae9a] },
    { wall: [4, 0xdbc294], base: [4, 0xc2a87b], trim: [5, 0xe3cfa6], frame: 0xd6cfbc, door: 0x4a2018, accent: 0xa9772a, roof: 0x59606a, party: [5, 0xc9b48d] },
  ],
  plaster: [
    { wall: [5, 0xd99a58], base: [6, 0xa9764a], trim: [5, 0xeadfc8], frame: 0xe8e0cf, door: 0x31503f, accent: 0x36614e, roof: 0xb4643f, party: [6, 0xc99060] },
    { wall: [5, 0xc96f57], base: [6, 0x8f5446], trim: [5, 0xe4d6bd], frame: 0xddd4c0, door: 0x2f4660, accent: 0x40647e, roof: 0xa85c3c, party: [5, 0xb86c56] },
    { wall: [5, 0xe3cf9c], base: [6, 0xb59c70], trim: [5, 0xf0e7d2], frame: 0x5e4534, door: 0x5c2f22, accent: 0x7a3a2c, roof: 0xb06a45, party: [5, 0xd0b986] },
    { wall: [5, 0x8fb0b4], base: [6, 0x6f8688], trim: [5, 0xe6e2d4], frame: 0xe6e0d0, door: 0x7a2f2a, accent: 0xc9c2ae, roof: 0xa9603f, party: [5, 0x86a0a2] },
    { wall: [6, 0xd7a39a], base: [6, 0x9c6f68], trim: [5, 0xe9dccd], frame: 0xe2d8c6, door: 0x264238, accent: 0x2f5a4e, roof: 0xae6544, party: [6, 0xc0948a] },
  ],
  warehouse: [
    { wall: [2, 0x6d4438], base: [2, 0x46302a], trim: [2, 0x7c5142], frame: 0x20262a, door: 0x39505e, accent: 0x6e3b2a, roof: 0x3a3c3e, party: [2, 0x64443a], wood: 0x6a4e38 },
    { wall: [0, 0x7f4c38], base: [12, 0x8b8072], trim: [0, 0x6b3a2d], frame: 0x2e4038, door: 0x55606a, accent: 0x2f4f44, roof: 0x3a3c3e, party: [0, 0x6f3e30], wood: 0x5c4634 },
    { wall: [3, 0xb4aa98], base: [2, 0x3f3935], trim: [3, 0xa0968a], frame: 0x1b1e20, door: 0x8a3a2a, accent: 0x39434a, roof: 0x3a3c3e, party: [1, 0x9a8468], wood: 0x6a4e38 },
  ],
  deco: [
    { wall: [5, 0xe9e0c9], base: [13, 0x2f5a58], trim: [5, 0x3f7a78], frame: 0x2e4a4c, door: 0x9a7436, accent: 0x2f6a68, roof: 0x77736a, party: [5, 0xd9cfb6] },
    { wall: [5, 0xe8cfc0], base: [13, 0x6e4038], trim: [5, 0xf1e8dc], frame: 0x6a2f2c, door: 0x6a3a2c, accent: 0x8a3f3a, roof: 0x77736a, party: [5, 0xd8c0b2] },
    { wall: [5, 0xdfe2d6], base: [13, 0x23282c], trim: [5, 0xc79a4a], frame: 0x24282b, door: 0x2b2f33, accent: 0xb98a3c, roof: 0x77736a, party: [5, 0xcfd2c6] },
  ],
  slab: [
    { wall: [8, 0xb7b2a7], base: [8, 0x807c74], trim: [8, 0xcac5b9], frame: 0xd9d8d2, door: 0x3c5a6a, accent: 0xbf7a2c, roof: 0x55534e, party: [8, 0xa9a49a] },
    { wall: [8, 0xa9a69f], base: [7, 0x8a5a4a], trim: [8, 0xbdb9ae], frame: 0xcfcdc5, door: 0x7a3326, accent: 0x3f7a86, roof: 0x55534e, party: [8, 0x9c988f] },
    { wall: [8, 0xc0b6a2], base: [8, 0x736c60], trim: [8, 0xd2c8b4], frame: 0x4a4038, door: 0x3a4a3a, accent: 0x8a3a30, roof: 0x55534e, party: [8, 0xb0a692] },
  ],
  office: [
    { wall: [8, 0xa9adb0], base: [12, 0x6a6c6e], trim: [9, 0x9aa2a8], frame: 0x2a2f33, door: 0x2a2f33, accent: 0x36505e, roof: 0x55585a, party: [8, 0x9c9fa1] },
    { wall: [8, 0x8a8379], base: [12, 0x4a443e], trim: [9, 0x5a4a3c], frame: 0x2c2520, door: 0x2c2520, accent: 0x6a4a2c, roof: 0x55524e, party: [8, 0x8a8379] },
    { wall: [8, 0xc4c6c4], base: [12, 0x9a9a96], trim: [9, 0xd4d6d4], frame: 0x50585c, door: 0x50585c, accent: 0x50585c, roof: 0x6a6c6c, party: [8, 0xb4b6b4] },
  ],
  narrow: [
    { wall: [0, 0x6c3e30], base: [12, 0x9a8c76], trim: [4, 0xd8cbb0], frame: 0xefe8d8, door: 0x1f3a2c, accent: 0xcfae5a, roof: 0x8a4a34, party: [1, 0x9a7a58] },
    { wall: [2, 0x4f3f38], base: [12, 0x8a7f70], trim: [4, 0xcabfa8], frame: 0xefe8d8, door: 0x5c1f1c, accent: 0xb8b0a0, roof: 0x8a4a34, party: [2, 0x5a4840] },
    { wall: [5, 0x3f5a6c], base: [12, 0x8a8072], trim: [5, 0xe6ddc8], frame: 0xf2ecdf, door: 0x2a2f36, accent: 0xd0b070, roof: 0x8a4a34, party: [1, 0x9a7a58] },
  ],
  cinema: [
    { wall: [5, 0xd8b98e], base: [13, 0x64302c], trim: [5, 0xefe2c8], frame: 0x2e2a28, door: 0x7a2420, accent: 0x8e2622, roof: 0x55524e, party: [0, 0x9a5544] },
    { wall: [5, 0x7c9a9c], base: [13, 0x1f3a48], trim: [5, 0xe6dcc4], frame: 0x24282b, door: 0x8a6a30, accent: 0x1f5260, roof: 0x55524e, party: [1, 0xa08660] },
    { wall: [5, 0xd9d4c6], base: [13, 0x2b3330], trim: [5, 0xb98f4a], frame: 0x24282b, door: 0x6a2a24, accent: 0x2f5f4a, roof: 0x55524e, party: [2, 0x5a463c] },
  ],
  terrace: [
    { wall: [1, 0xc0a068], base: [1, 0xa08458], trim: [5, 0xe6ddca], frame: 0xf0ebe0, door: 0x1f3550, accent: 0x6a2f2a, roof: 0x5a626c, party: [1, 0xa88c60] },
    { wall: [0, 0x98573f], base: [0, 0x824a36], trim: [5, 0xe2d8c4], frame: 0xf0ebe0, door: 0x5c1a1a, accent: 0x2f4a3a, roof: 0x545a62, party: [0, 0x8c4a3a] },
    { wall: [3, 0xd9d2c4], base: [3, 0xbcb4a6], trim: [5, 0xf0eadd], frame: 0xf2eee4, door: 0xa98a2c, accent: 0x3a4a5a, roof: 0x5a626c, party: [1, 0xa88c60] },
    { wall: [1, 0xa88a5e], base: [5, 0xdcd3c0], trim: [5, 0xded5c2], frame: 0xece6d8, door: 0x23483a, accent: 0x3a4a5a, roof: 0x505862, party: [1, 0x92784f] },
  ],
  infill: [
    { wall: [3, 0xc2b7a6], base: [2, 0x3c3936], trim: [8, 0xb0aca4], frame: 0x24282b, door: 0x24282b, accent: 0x4a4642, roof: 0x3a4046, party: [3, 0xb0a696] },
    { wall: [0, 0x8f6049], base: [8, 0x8e8a84], trim: [8, 0xa8a49c], frame: 0x2e2c2a, door: 0x2e2c2a, accent: 0x5a4a3c, roof: 0x6a4a3a, party: [0, 0x80503f] },
    { wall: [2, 0x55504c], base: [8, 0x7a7772], trim: [8, 0x9c9992], frame: 0xa8742c, door: 0x2a2c2e, accent: 0x5a4a3c, roof: 0x2f3438, party: [2, 0x4e4a46] },
  ],
  workshop: [
    { wall: [9, 0x7f8f8c], base: [0, 0x8e4e3c], trim: [8, 0xa8a298], frame: 0x3a4a46, door: 0xb0a890, accent: 0x6a8a92, roof: 0x8a8c8a, party: [0, 0x84493a] },
    { wall: [9, 0x9a5a42], base: [1, 0xa08660], trim: [8, 0xa8a298], frame: 0x2a2c2e, door: 0x8fa0a4, accent: 0xb59a5a, roof: 0x7a7470, party: [1, 0x94794f] },
    { wall: [9, 0xb8b4a6], base: [2, 0x5a463c], trim: [8, 0xa8a298], frame: 0x46525a, door: 0x6f8a7a, accent: 0x9a4a36, roof: 0x8a8c8a, party: [2, 0x64483c] },
  ],
};
export const WIDE = 20;      // texels to a row: sixteen colours and a few measures

const _c = new THREE.Color();
/** @returns {{texture:THREE.DataTexture, rows:Object<string, number[]>}} */
export function buildLooks() {
  const names = Object.keys(KINDS);
  let n = 0;
  for (const k of names) n += LIVERIES[k].length;
  const d = new Float32Array(WIDE * n * 4);
  const rows = {};
  let r = 0;
  for (const k of names) {
    const K = KINDS[k];
    rows[k] = [];
    for (const L of LIVERIES[k]) {
      const put = (slot, v, layer = 5) => {
        const [a, hex] = Array.isArray(v) ? v : [layer, v];
        _c.setHex(hex);
        // What looks right on a swatch is a toy the size of a house.
        const y = 0.2126 * _c.r + 0.7152 * _c.g + 0.0722 * _c.b;
        const k = slot === C.WALL || slot === C.BASE || slot === C.PARTY ? 0.74 : 0.62;
        // Brick is brown more than it is red; only the paint on a tin is red.
        if (_c.r > _c.g * 1.7 && slot !== C.ACCENT && slot !== C.DOOR) { _c.g += (_c.r - _c.g) * 0.06; _c.r *= 0.96; }
        _c.setRGB(y + (_c.r - y) * k, y + (_c.g - y) * k, y + (_c.b - y) * k);
        d.set([_c.r, _c.g, _c.b, a], (r * WIDE + slot) * 4);
      };
      put(C.WALL, L.wall); put(C.BASE, L.base); put(C.TRIM, L.trim); put(C.FRAME, L.frame); put(C.DOOR, L.door);
      put(C.IRON, L.iron ?? IRON); put(C.ACCENT, L.accent); put(C.ROOF, L.roof, k === 'boulevard' || k === 'terrace' ? 11 : k === 'workshop' || k === 'infill' ? 9 : 10);
      put(C.PARTY, L.party); put(C.ODDS, [0x6fb0b8, 0xe8b85a, 0x8fb0d0, 0xe0907a][r % 4], 1); put(C.STONE, 0xb9b3a6, 8); put(C.BLACK, 0x2a2a2b); put(C.WHITE, 0xe9e7e1);
      put(C.CLAY, 0xb0623f); put(C.ZINC, 0x8f959a); put(C.WOOD, L.wood ?? 0x6b4a30);
      d.set([K.cutAt ?? 2, K.f, 0, 0], (r * WIDE + 16) * 4);
      rows[k].push(r);
      r++;
    }
  }
  const t = new THREE.DataTexture(d, WIDE, n, THREE.RGBAFormat, THREE.FloatType);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return { texture: t, rows };
}

/* ------------------------------------------------------------- the shader */

/** Leaves storeys out: theirs fold up into a point, and everything above comes down. */
const CUT = /* glsl */`
	{
		ivec2 hRow = ivec2( 16, int( instanceColor.x + 0.5 ) );
		vec4 hm = texelFetch( tLook, hRow, 0 );
		float hCut = floor( instanceColor.z + 0.5 ), hF = aKind.z;
		if ( hCut > 0.5 && hF > hm.x - 0.5 ) {
			if ( hF < hm.x + hCut - 0.5 ) transformed = vec3( 0.0, - 9.0, 0.0 );
			else transformed.y -= hCut * hm.y;
		}
	}
`;

const VERT_PARS = /* glsl */`
	attribute vec4 aKind; attribute vec4 aDirt; attribute vec4 aWin;
	uniform highp sampler2D tLook;
	varying vec3 vPW; varying vec3 vPN; varying vec2 vU; varying vec4 vDirt;
	flat varying vec4 vTint; flat varying vec4 vWin; flat varying vec4 vWho;
`;
const VERT = /* glsl */`
	${CUT}
	vec4 pw = vec4( transformed, 1.0 );
	vec3 pn = objectNormal;
	pw = instanceMatrix * pw;
	pn = mat3( instanceMatrix ) * pn;
	vPW = ( modelMatrix * pw ).xyz;
	vPN = normalize( pn );
	vU = uv; vDirt = aDirt; vWin = aWin;
	{
		float seed = instanceColor.y;
		vec4 tint = texelFetch( tLook, ivec2( int( aKind.y + 0.5 ), int( instanceColor.x + 0.5 ) ), 0 );
		float m = aKind.x > 15.5 && aKind.x < 31.5 ? tint.a : aKind.x;
		// No two houses off the same drawing are quite the same colour.
		if ( aKind.y < 8.5 ) tint.rgb *= ( 0.88 + 0.24 * fract( seed * 7.31 ) ) * ( 1.0 + ( vec3( fract( seed * 3.7 ), 0.5, fract( seed * 5.9 ) ) - 0.5 ) * 0.14 );
		vTint = vec4( tint.rgb, m );
		vWho = vec4( seed, aKind.z, aKind.y, aKind.w );
	}
`;

const FRAG_PARS = /* glsl */`
	precision highp sampler2DArray;
	uniform sampler2DArray tWallD; uniform sampler2DArray tWallN;
	uniform sampler2D tBitsD; uniform sampler2D tBitsN;
	varying vec3 vPW; varying vec3 vPN; varying vec2 vU; varying vec4 vDirt;
	flat varying vec4 vTint; flat varying vec4 vWin; flat varying vec4 vWho;
	uniform float uTime; uniform float uWet; uniform float uSnow; uniform float uNightP;
	vec3 gGlow = vec3( 0.0 );      // light that comes out of it
	vec3 gN = vec3( 0.5, 0.5, 1.0 );
	float gGlass = 0.0;
	float gR = 0.9; float gO = 1.0;
	const float SIZE[14] = float[14]( ${SIZES.map((v) => v.toFixed(2)).join(', ')} );
	float h1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
	float h2( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 9751.33 ); }
	vec4 bitAt( vec4 r, vec2 q ) {
		return texture( tBitsD, vec2( ( r.x + r.z * clamp( q.x, 0.01, 0.99 ) ) / 2048.0, 1.0 - ( r.y + r.w * ( 1.0 - clamp( q.y, 0.01, 0.99 ) ) ) / 1024.0 ) );
	}
#ifndef USE_FOG
	${SKY_PARS}
#endif

	// Nothing on a shelf is as loud as its label.
	vec3 goods( vec3 c ) { return mix( vec3( dot( c, vec3( 0.3, 0.55, 0.15 ) ) ), c, 0.66 ) * 0.85; }
	/** What stands on a ledge at height y0: four metres of picture, shrunk to the size things are. */
	vec4 setOut( vec2 s, float y0, float pick ) {
		vec2 q = vec2( s.x / 2.7, ( s.y - y0 ) / 0.84 );
		if ( q.y < 0.0 || q.y > 1.0 ) return vec4( 0.0 );
		vec4 b = bitAt( vec4( 2.0 + floor( h1( floor( q.x ) * 3.0 + pick ) * 4.0 ) * 512.0, 802.0, 508.0, 156.0 ), vec2( fract( q.x ), q.y ) );
		return vec4( goods( b.rgb ), smoothstep( 0.35, 0.65, b.a ) );
	}

	/**
	 * The room behind a pane. at: where on the pane, in metres from the room's own
	 * corner; d: the line of sight, x to the right, y up, z inwards.
	 */
	vec3 roomAt( vec2 at, vec3 d, vec2 wh, float die, bool shop, float life, float on ) {
		float deep = shop ? 3.6 : min( 4.2, wh.x + 0.8 );
		vec3 a = vec3( at, 0.0 );
		vec3 iv = 1.0 / ( abs( d ) + 1e-4 );
		vec3 far = vec3( d.x > 0.0 ? wh.x - a.x : a.x, d.y > 0.0 ? wh.y - a.y : a.y, deep );
		vec3 t3 = far * iv;
		float t = min( t3.x, min( t3.y, t3.z ) );
		vec3 p = a + d * t;
		float k0 = h1( die * 0.37 + 1.7 ), k1 = h1( die * 0.71 + 4.1 ), k2 = h1( die * 0.13 + 9.2 );
		vec3 lampC = k2 < 0.72 ? vec3( 1.25, 0.60, 0.21 ) : k2 < 0.9 ? vec3( 1.1, 0.78, 0.48 ) : vec3( 0.50, 0.68, 1.0 );
		lampC *= 0.45 + 1.05 * fract( k1 * 17.0 );      // a reading lamp here, a chandelier there
		if ( shop ) lampC = k2 < 0.7 ? vec3( 1.0, 0.76, 0.46 ) : vec3( 0.94, 0.97, 1.0 );
		if ( life > 0.5 ) lampC = mix( vec3( 1.0, 0.86, 0.66 ), vec3( 0.86, 0.95, 1.0 ), k2 );
		vec3 wall = mix( vec3( 0.62, 0.56, 0.46 ), k0 < 0.3 ? vec3( 0.34, 0.44, 0.42 ) : k0 < 0.6 ? vec3( 0.62, 0.42, 0.30 ) : vec3( 0.66, 0.63, 0.57 ), 0.8 );
		if ( shop ) wall *= 0.72;
		if ( life > 0.5 ) wall = mix( vec3( 0.42, 0.42, 0.40 ), vec3( 0.30, 0.22, 0.17 ), step( 1.5, life ) * k0 );
		vec3 c = wall;
		vec3 lamp = vec3( wh.x * ( 0.35 + 0.3 * k0 ), wh.y - ( shop ? 0.25 : 0.55 ), deep * 0.5 );
		float ao = 1.0;
		if ( t == t3.z ) {
			vec2 q = p.xy;
			if ( shop ) {
				float cell = floor( q.x / 6.0 );
				vec4 s = bitAt( vec4( 2.0 + floor( h1( cell + die ) * 4.0 ) * 512.0, 578.0, 508.0, 220.0 ), vec2( fract( q.x / 6.0 ), q.y / 2.6 ) );
				if ( q.y < 2.6 ) c = mix( c, goods( s.rgb ), smoothstep( 0.3, 0.6, s.a ) );
			} else {
				vec4 s = bitAt( vec4( 2.0 + floor( k2 * 7.99 ) * 256.0, 386.0, 252.0, 188.0 ), vec2( fract( q.x / 4.0 + k0 ), q.y / 3.0 ) );
				if ( q.y < 3.0 ) c = mix( c, s.rgb, smoothstep( 0.3, 0.6, s.a ) );
			}
			ao = smoothstep( -0.3, 0.5, min( q.x, wh.x - q.x ) );
		} else if ( t == t3.y ) {
			if ( d.y > 0.0 ) {
				c = vec3( 0.60 );
				if ( shop || life > 0.5 ) { vec2 g = abs( fract( p.xz / vec2( 1.5, 1.2 ) ) - 0.5 ); gGlow += lampC * on * step( max( g.x - 0.10, g.y - 0.38 ), 0.0 ) * 2.0; }
			} else { float b = fract( p.x * 7.0 ); c = vec3( 0.30, 0.19, 0.11 ) * ( 0.8 + 0.4 * h1( floor( p.x * 7.0 ) ) ) * smoothstep( 0.0, 0.06, b ); ao = 0.8; }
		} else {
			c *= 0.9;
			// A door, or a picture: something to tell the side walls from nothing.
			if ( ! shop && abs( p.z - deep * 0.62 ) < 0.45 && p.y < 2.1 ) c = vec3( 0.46, 0.40, 0.33 ) * ( abs( p.z - deep * 0.62 ) < 0.38 ? 1.0 : 1.35 );
			if ( shop && p.y < 2.6 ) {
				vec4 s = bitAt( vec4( 2.0 + ( d.x > 0.0 ? 0.0 : 2.0 ) * 512.0, 578.0, 508.0, 220.0 ), vec2( p.z / 6.0 + 0.02, p.y / 2.6 ) );
				c = mix( c, goods( s.rgb ) * 0.8, smoothstep( 0.3, 0.6, s.a ) );
			}
			ao = smoothstep( -0.4, 0.6, min( p.z, deep - p.z ) );
		}
		// Daylight falls in through the window and runs out toward the back.
		vec3 day = uSkyL * ( 0.44 * exp( - p.z * 0.8 ) + 0.04 ) * ( 0.5 + 0.5 * ao );
		vec3 L = lamp - p;
		float near = 1.0 / ( 0.55 + dot( L, L ) * 0.42 );
		vec3 lit = lampC * on * ( near * ( shop ? 2.0 : 1.9 ) + ( shop ? 0.22 : 0.16 ) ) * ( shop ? 0.72 + 1.15 * uNightP : 1.0 ) * ( 0.4 + 0.6 * ao );
		c *= day + lit;
		// The lamp itself: a shade hanging from the ceiling.
		if ( ! shop && life < 0.5 ) {
			float tl = dot( lamp - a, d );
			vec3 q = a + d * tl - lamp;
			float r = length( q * vec3( 1.0, 1.35, 1.0 ) );
			if ( tl < t && on > 0.5 ) { float s = smoothstep( 0.20, 0.17, r ); c = mix( c, lampC * ( on * 2.6 + 0.12 ), s ); c += lampC * on * 0.22 * exp( - r * 4.0 ); }
		}
		return c;
	}

	/** Curtains, a net, a blind: whatever hangs just inside. rgb and how much it hides. */
	vec4 drapes( vec2 at, vec2 q, float die, float life ) {
		if ( life > 1.5 ) return vec4( 0.0 );
		float k = h1( die * 0.53 + 2.3 ) * ( life > 0.5 ? 0.5 : 1.0 ) + ( life > 0.5 ? 0.70 : 0.0 ), g = h1( die * 0.91 + 6.1 ), w = h1( die * 0.29 + 8.8 );
		vec3 dye = g < 0.52 ? vec3( 0.70, 0.66, 0.58 ) : g < 0.64 ? vec3( 0.36, 0.13, 0.10 ) : g < 0.78 ? vec3( 0.22, 0.28, 0.32 ) : g < 0.90 ? vec3( 0.50, 0.40, 0.22 ) : vec3( 0.24, 0.30, 0.22 );
		float fold = 0.72 + 0.28 * sin( at.x * 58.0 + sin( at.y * 2.3 + die ) * 1.3 );
		if ( k < 0.52 ) {
			float open = 0.10 + 0.34 * w;
			// Gathered at the side and wider at the foot, never a ruled line.
			float e = min( q.x, 1.0 - q.x ) - open * ( 0.78 + 0.22 * ( 1.0 - q.y ) );
			return vec4( dye * fold, 1.0 - smoothstep( -0.008, 0.008, e ) );
		}
		if ( k < 0.70 ) return vec4( vec3( 0.80, 0.80, 0.76 ) * ( 0.85 + 0.15 * fold ), ( 0.66 + 0.12 * fold ) * ( 1.0 - smoothstep( -0.01, 0.01, q.y - 0.55 - 0.5 * w ) ) );
		if ( k < 0.86 ) {
			float y = 1.0 - ( 0.15 + 0.75 * w ), s = fract( at.y / 0.055 ), px = fwidth( at.y / 0.055 );
			return vec4( vec3( 0.74, 0.72, 0.66 ) * mix( 0.55 + 0.45 * s, 0.77, smoothstep( 0.3, 1.0, px ) ), smoothstep( y - 0.004, y + 0.004, q.y ) * mix( smoothstep( 0.0, 0.12, s ), 0.9, smoothstep( 0.3, 1.0, px ) ) );
		}
		return vec4( 0.0 );
	}

	/** A bar every 1/n of the pane, as wide as it really is; fades to its average far away. */
	float lineAt( float x, float n, float w, float span ) {
		float u = x * n, px = max( fwidth( x ) * span, 1e-5 );
		float i = floor( u + 0.5 );
		float d = abs( u - i ) / n * span;
		float k = clamp( ( w - d ) / px + 0.5, 0.0, 1.0 ) * min( 1.0, w * 2.0 / px + 0.2 );
		return i < 0.5 || i > n - 0.5 ? 0.0 : k;
	}
`;

/** What the surface is, in place of reading one picture. */
const MAP = /* glsl */`
	{
		float m = vTint.a, seed = vWho.x;
		vec3 wn = normalize( vPN );
		gO = vDirt.x;
		if ( m < 15.5 ) {
			int L = int( m + 0.5 );
			vec2 w = vU + vec2( seed * 13.7, 0.0 );
			vec3 uvw = vec3( w / SIZE[ L ], float( L ) );
			vec4 t, n;
			#ifndef LEAN
			if ( L > 4 && L < 9 ) {
				// Stains and patches are what an eye counts. So every region of the wall takes
				// its piece from another corner of the scan, and runs over into the next one.
				float l = textureLod( tNoise, w * 0.10 + seed, 0.0 ).a * 7.0, i = floor( l ), b = l - i;
				vec2 oa = sin( vec2( 3.0, 7.0 ) * i ), ob = sin( vec2( 3.0, 7.0 ) * ( i + 1.0 ) ), gx = dFdx( w ) / SIZE[ L ], gy = dFdy( w ) / SIZE[ L ];
				vec4 ta = textureGrad( tWallD, uvw + vec3( oa, 0.0 ), gx, gy ), tb = textureGrad( tWallD, uvw + vec3( ob, 0.0 ), gx, gy );
				b = smoothstep( 0.25, 0.75, b - 0.35 * dot( ta.rgb - tb.rgb, vec3( 1.0 ) ) );
				t = mix( ta, tb, b );
				n = textureGrad( tWallN, uvw + vec3( b < 0.5 ? oa : ob, 0.0 ), gx, gy );
			} else
			#endif
			{ t = texture( tWallD, uvw ); n = texture( tWallN, uvw ); }
			vec3 c = t.rgb * 4.0;
			// Where the plaster has come off, the scan is two walls at once and shouts.
			if ( L == 6 || L == 7 ) c = mix( vec3( dot( c, vec3( 0.3, 0.55, 0.15 ) ) * 0.4 + 0.6 ), c, L == 6 ? 0.48 : 0.62 );
			#ifndef LEAN
			vec4 f = texture( tNoise, w * 0.083 + seed );
			vec4 g = texture( tNoise, w * vec2( 0.61, 0.57 ) + 0.3 );
			c *= 0.80 + 0.22 * f.b + 0.18 * g.a;
			// One brick in a while was fired harder than its neighbours.
			c = mix( c, c * vec3( 1.08, 0.98, 0.90 ), f.a * 0.6 );
			#else
			vec4 f = vec4( 0.5 ), g = vec4( 0.5 );
			#endif
			c *= vTint.rgb;
			gN = n.rgb; gR = clamp( n.b * 1.05, 0.25, 1.0 ); gO *= mix( 1.0, n.a, 0.85 );
			// Rain carries the soot off a ledge down the wall, in streaks.
			#ifndef LEAN
			float run = texture( tNoise, vec2( w.x * 1.35, w.y * 0.045 + seed ) ).a * 0.6 + texture( tNoise, vec2( w.x * 3.9, w.y * 0.07 ) ).b * 0.4;
			#else
			float run = 0.6;
			#endif
			float dirt = vDirt.y * vDirt.y * smoothstep( 0.35, 0.80, run + vDirt.y * 0.25 ) * 0.62;
			dirt = max( dirt, vDirt.z * ( 0.30 + 0.45 * run ) );
			dirt = max( dirt, ( 1.0 - vDirt.x ) * 0.35 );
			if ( abs( wn.y ) < 0.5 ) {
				// The foot of a wall drinks from the ground, and never quite dries.
				float damp = ( 1.0 - smoothstep( 0.15, 1.35, vPW.y + ( g.a - 0.5 ) * 0.9 + ( f.b - 0.5 ) * 0.7 ) );
				dirt = max( dirt, damp * 0.62 );
				float moss = ( 1.0 - smoothstep( 0.02, 0.34, vPW.y + ( g.b - 0.5 ) * 0.5 ) ) * smoothstep( 0.4, 0.7, g.a );
				c = mix( c, vec3( 0.10, 0.13, 0.045 ), moss * 0.55 );
			}
			vec3 soot = vec3( dot( c, vec3( 0.3, 0.5, 0.2 ) ) ) * vec3( 0.30, 0.27, 0.235 );
			diffuseColor.rgb = mix( c, soot, dirt );
			gR = mix( gR, 0.95, dirt * 0.6 );
		} else if ( m < 32.5 ) {
			// Paint on iron or wood. Where it is knocked or weathered the primer shows.
			vec4 g = texture( tNoise, vec2( vPW.x + vPW.z, vPW.y ) * 1.9 + seed );
			float chip = smoothstep( 0.92, 0.97, g.a ) * ( 0.15 + 0.85 * smoothstep( 1.4, 0.0, vPW.y ) );
			diffuseColor.rgb = vTint.rgb * ( 0.86 + 0.24 * g.b );
			diffuseColor.rgb = mix( diffuseColor.rgb, dot( vTint.rgb, vec3( 0.33 ) ) < 0.08 ? vec3( 0.16, 0.075, 0.04 ) : vTint.rgb * 0.45 + 0.05, chip * 0.5 );
			diffuseColor.rgb *= mix( 0.66, 1.0, smoothstep( 0.0, 0.5, vPW.y ) ) * mix( 0.8, 1.0, vDirt.x );
			gR = mix( 0.42, 0.75, max( chip, g.a * 0.5 ) );
			#ifdef LEAN
			gR = 0.6;
			#endif
		} else if ( m < 34.5 ) {
			bool shop = m > 33.5;
			vec2 span = vDirt.zw * 10.0, at = vDirt.xy * 10.0 + vU * span;
			float code = vWin.w, nx = mod( code, 8.0 ), ny = mod( floor( code / 8.0 ), 8.0 );
			float meet = mod( floor( code / 64.0 ), 2.0 ), rim = floor( code / 128.0 );
			float die = vWin.z + floor( seed * 97.0 ) + vWho.y * 5.0, life = vWho.w;
			float bar = 0.0;
			if ( nx > 1.5 ) bar = max( bar, lineAt( vU.x, nx, 0.016, span.x ) );
			if ( ny > 1.5 ) bar = max( bar, lineAt( vU.y, ny, 0.016, span.y ) );
			if ( rim > 0.5 ) {
				vec2 e = min( vU, 1.0 - vU ) * span, px = fwidth( vU ) * span + 1e-5;
				bar = max( bar, max( clamp( ( 0.065 - e.x ) / px.x + 0.5, 0.0, 1.0 ), clamp( ( 0.065 - e.y ) / px.y + 0.5, 0.0, 1.0 ) ) );
			}
			if ( meet > 0.5 ) bar = max( bar, clamp( ( 0.035 - abs( vU.y - 0.5 ) * span.y ) / ( fwidth( vU.y ) * span.y + 1e-5 ) + 0.5, 0.0, 1.0 ) );
			vec3 v = normalize( vPW - cameraPosition );
			vec3 T = normalize( vec3( wn.z, 0.0, - wn.x ) + 1e-5 );
			vec3 d = vec3( dot( v, T ), v.y, - dot( v, wn ) );
			vec3 room = vec3( 0.03 );
			#ifndef LEAN
			if ( d.z > 0.02 ) {
				vec2 wh = vWin.xy * 0.1;
				vec4 dr = vec4( 0.0 );
				// Somebody is at home, or has left the light on. Shops have theirs on all day.
				float on = shop ? 1.0 : step( 1.0 - ( life > 0.5 ? 0.50 : 0.46 ) * min( 1.0, uNightP * 1.4 ) - ( life > 0.5 && life < 1.5 ? 0.22 : 0.05 ), h1( die * 0.71 + 4.1 ) );
				if ( shop ) {
					// What is set out in the window stands a hand's breadth behind the glass.
					vec2 s = at + d.xy / d.z * 0.35;
					dr = life > 0.5 ? vec4( 0.0 ) : setOut( s, 0.58, die );
					dr.rgb *= 0.55 + uSkyL * 0.35 + 0.35 * uNightP;
					if ( dr.a < 0.5 && life < 0.5 ) {
						// And a table further in, past which you see the back of the shop.
						s = at + d.xy / d.z * 1.9 + vec2( 1.7, 0.0 );
						vec4 b = setOut( s, 0.80, die + 5.0 );
						float u = fract( s.x / 2.7 ), top = step( 0.0, s.y ) * step( s.y, 0.80 ) * step( 0.14, u ) * step( u, 0.86 );
						dr = vec4( mix( vec3( 0.16, 0.10, 0.06 ) * ( s.y > 0.74 ? 1.8 : 0.35 + s.y * 0.5 ), b.rgb * 0.75, b.a ), max( top, b.a ) );
					}
				} else {
					vec2 s = d.xy / d.z * 0.10;
					dr = drapes( at + s, clamp( vU + s / max( span, 0.3 ), 0.0, 1.0 ), die, life );
					dr.rgb *= uSkyL * 0.30 + on * vec3( 1.25, 0.58, 0.18 ) * ( 0.30 + 0.90 * fract( h1( die * 0.71 + 4.1 ) * 17.0 ) );
				}
				room = dr.a < 0.995 ? roomAt( at, d, wh, die, shop, life, on ) : vec3( 0.0 );
				room = mix( room, dr.rgb, dr.a );
			}
			#else
			// The smallest phones get a picture hung a little way in, for one read of the sheet.
			{
				float on = shop ? 1.0 : step( 1.0 - 0.5 * uNightP, h1( die * 0.71 + 4.1 ) );
				vec2 s = at + d.xy / max( d.z, 0.2 ) * ( shop ? 1.6 : 0.1 );
				if ( shop ) {
					vec4 b = bitAt( vec4( 2.0 + floor( h1( floor( s.x / 6.0 ) + die ) * 4.0 ) * 512.0, 578.0, 508.0, 220.0 ), vec2( fract( s.x / 6.0 ), s.y / 2.6 ) );
					vec3 wall = mix( vec3( 0.44, 0.38, 0.29 ), vec3( 0.34, 0.38, 0.36 ), step( 0.5, h1( die * 0.37 + 1.7 ) ) );
					room = ( s.y < 0.12 ? vec3( 0.16, 0.10, 0.06 ) : mix( wall, b.rgb * 0.75, step( 0.45, b.a ) * step( s.y, 2.6 ) ) ) * vec3( 1.0, 0.86, 0.66 ) * ( 0.55 + 0.55 * uNightP );
				} else {
					float open = 0.10 + 0.40 * h1( die * 0.29 + 8.8 ), e = min( vU.x, 1.0 - vU.x );
					vec3 dye = mix( vec3( 0.70, 0.66, 0.58 ), vec3( 0.34, 0.24, 0.18 ), step( 0.6, h1( die * 0.91 + 6.1 ) ) );
					float cl = step( e, open );
					room = mix( vec3( 0.03 ), dye * ( 0.8 + 0.2 * sin( at.x * 40.0 ) ), cl ) * uSkyL * 0.28 + vec3( 0.95, 0.58, 0.26 ) * on * ( cl > 0.5 ? 0.42 : 0.62 ) * uNightP;
				}
			}
			#endif
			// The pane is set back: its head lies in the shade of the wall above.
			diffuseColor.rgb = mix( vec3( 0.0 ), vTint.rgb * 0.9, bar );
			gGlow = ( gGlow + room ) * ( 1.0 - bar ) * 0.92;
			gGlass = 1.0 - bar;
			gR = mix( 0.06, 0.5, bar );
			gO = mix( 0.0, 0.85, bar );
		} else if ( m < 35.5 ) {
			vec4 t = texture( tBitsD, vU );
			float px = max( length( fwidth( vU ) * vec2( 2048.0, 1024.0 ) ), 1.0 );
			// Close by, iron has an edge. Further off a railing is a veil: columns of the
			// screen by turns, which is what bars come down to.
			float gp = mod( floor( gl_FragCoord.x ), 4.0 );
			float di = gp < 0.5 ? 0.14 : gp < 1.5 ? 0.62 : gp < 2.5 ? 0.30 : 0.80;
			if ( t.a * 1.15 < mix( 0.45, di, smoothstep( 1.6, 3.2, px ) ) ) discard;
			vec4 n = texture( tBitsN, vU );
			diffuseColor.rgb = t.rgb * vTint.rgb;
			gN = n.rgb; gR = clamp( n.b, 0.2, 1.0 ); gO *= n.a;
			diffuseColor.rgb *= mix( 0.62, 1.0, smoothstep( 0.0, 0.7, vPW.y ) );
		} else if ( m < 36.5 ) {
			// Canvas: two colours by turns, bleached along the top.
			float px = fwidth( vU.x ) / 0.24, u = vU.x / 0.48;
			float s = abs( fract( u ) - 0.5 ) * 2.0;
			s = smoothstep( 0.5 - px, 0.5 + px, s );
			vec3 c = fract( seed * 11.0 ) < 0.25 ? vTint.rgb : mix( vTint.rgb, vec3( 0.74, 0.71, 0.63 ), s );
			vec4 g = texture( tNoise, vU * vec2( 0.3, 0.7 ) + seed );
			diffuseColor.rgb = c * ( 0.78 + 0.3 * g.b ) * mix( 1.0, 0.72, ( 1.0 - vU.y ) * g.a * 0.6 );
			gR = 0.95;
			gGlow = diffuseColor.rgb * uSkyL * ( wn.y < 0.0 ? 0.35 : 0.0 );     // the sun through the cloth
		} else {
			diffuseColor.rgb = vTint.rgb * 0.7;
			gGlow = mix( vTint.rgb, vec3( 1.0, 0.78, 0.46 ), 0.55 ) * vDirt.w * ( 0.35 + 1.7 * uNightP );
			gR = 0.4;
		}
		#ifdef USE_FOG
		// Contact: no sky reaches the corner between a wall and the pavement.
		gO *= mix( 0.45, 1.0, smoothstep( -0.02, 0.75, vPW.y ) );
		#endif
		if ( gGlass < 0.5 ) {
			diffuseColor.rgb *= mix( 1.0, 0.64, uWet * ( m < 15.5 ? 1.0 : 0.35 ) );
			float sn = uSnow * smoothstep( 0.55, 0.9, wn.y );
			diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.66, 0.72 ), sn );
		}
	}
`;

const NORMAL = /* glsl */`
	gRough = gR; gOcc = gO;
	if ( gGlass < 0.5 && ( vTint.a < 15.5 || ( vTint.a > 34.5 && vTint.a < 35.5 ) ) ) {
		vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition );
		vec2 s0 = dFdx( vU ), s1 = dFdy( vU );
		vec3 a = cross( q1, normal ), b = cross( normal, q0 );
		vec3 tt = a * s0.x + b * s1.x, bb = a * s0.y + b * s1.y;
		float det = max( dot( tt, tt ), dot( bb, bb ) );
		float k = det == 0.0 ? 0.0 : inversesqrt( det );
		vec2 nn = ( gN.xy * 2.0 - 1.0 ) * 1.25;
		normal = normalize( tt * nn.x * k + bb * nn.y * k + normal );
	}
	if ( vTint.a < 15.5 ) {${grain('vPW', 'vPN', '2.60', '0.75')}}
	gRough = mix( gRough, gRough * 0.35 + 0.10, uWet * smoothstep( -0.5, 0.5, normalize( vPN ).y ) );
`;

/** The sky in the glass, and the houses across the street in front of the sky. */
const DISPLAY = /* glsl */`
	if ( gGlass > 0.02 ) {
		vec3 vd = normalize( vPW - cameraPosition ), wn = normalize( vPN );
		vec2 span = vDirt.zw * 10.0;
		// Old glass is never flat, and no two panes hang quite alike.
		vec2 pane = floor( vU * vec2( max( 1.0, mod( vWin.w, 8.0 ) ), max( 1.0, mod( floor( vWin.w / 8.0 ), 8.0 ) ) ) ) + vWin.z + vWho.y * 3.0;
		vec3 tip = vec3( 0.0 );
		#ifndef LEAN
		tip = vec3( h2( pane ), h2( pane + 7.7 ), h2( pane + 3.1 ) ) - 0.5;
		tip = tip * 0.045 + ( textureLod( tNoise, vU * span * 0.07 + vWho.x, 2.5 ).rgr - 0.5 ) * 0.05;
		#endif
		vec3 rf = reflect( vd, normalize( wn + tip ) );
		float up = abs( rf.y ) + 0.03;
		vec3 sk = skyAt( normalize( vec3( rf.x, up, rf.z ) ), 2.0 );
		#ifndef LEAN
		{
			// Across the street stands another row. It is only ever seen in here.
			float away = max( dot( rf, wn ), 0.06 );
			vec3 o = vPW + rf * ( 17.0 / away );
			float s = dot( o, vec3( wn.z, 0.0, - wn.x ) ), lot = floor( s / 11.0 );
			float tall = 9.0 + 13.0 * h1( lot + 3.0 );
			float soft = 0.35 + 17.0 / away * 0.012;
			float row = 1.0 - smoothstep( tall - soft, tall + soft, o.y );
			vec2 b = vec2( fract( s / 2.7 ), fract( o.y / 3.1 ) );
			float win = smoothstep( 0.22, 0.30, b.x ) * ( 1.0 - smoothstep( 0.70, 0.78, b.x ) ) * smoothstep( 0.20, 0.27, b.y ) * ( 1.0 - smoothstep( 0.74, 0.81, b.y ) );
			vec3 face = sk * mix( vec3( 0.46, 0.40, 0.35 ), vec3( 0.58, 0.55, 0.50 ), h1( lot + 8.0 ) );
			face = mix( face, sk * 0.24 + vec3( 1.0, 0.7, 0.36 ) * 0.5 * uNightP * step( 0.6, h2( floor( vec2( s / 2.7, o.y / 3.1 ) ) ) ), win * 0.8 );
			sk = mix( sk, face, row * ( 1.0 - smoothstep( 90.0, 200.0, 17.0 / away ) ) );
		}
		#endif
		float fr = 0.22 + 0.76 * pow( 1.0 - min( 1.0, abs( dot( vd, wn ) ) ), 4.0 );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, sk, gGlass * fr );
	}
`;

export function createSkin(tex, looks, night) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { ...FIELD, ...SKY, uNightP: night, tLook: { value: looks }, tWallD: { value: tex.wallD }, tWallN: { value: tex.wallN }, tBitsD: { value: tex.bitsD }, tBitsN: { value: tex.bitsN } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <color_vertex>', '')               // what stands there is not a colour
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
    let f = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define EMEEM_HOUSE`)
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${FRAG_PARS}`)
      .replace('#include <map_fragment>', MAP)
      .replace('#include <color_fragment>', '')
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <opaque_fragment>', 'outgoingLight = outgoingLight * ( 1.0 - gGlass * 0.9 ) + gGlow;\n#include <opaque_fragment>')
      .replace('#include <fog_fragment>', `${DISPLAY}\n#include <fog_fragment>`);
    shader.fragmentShader = giveMatter(f);
  };
  mat.customProgramCacheKey = () => 'emeem-house';
  // A house between the camera and the hand opens up around the hand.
  seeThrough(mat);

  // Its shadow has to lose the same storeys, and railings are holes in a sheet.
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.tLook = uniforms.tLook;
    shader.uniforms.tBitsD = uniforms.tBitsD;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aKind;\nuniform highp sampler2D tLook;\nvarying vec3 vCard;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CUT}\nvCard = vec3( uv, aKind.x );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tBitsD;\nvarying vec3 vCard;')
      .replace('#include <map_fragment>', 'if ( abs( vCard.z - 35.0 ) < 0.5 && texture2D( tBitsD, vCard.xy ).a < 0.4 ) discard;');
  };
  depth.customProgramCacheKey = () => 'emeem-house-depth';
  return { material: mat, depth };
}
