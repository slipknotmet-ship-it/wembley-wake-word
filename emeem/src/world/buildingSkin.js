import { EDGE } from './farTown.js';
import * as THREE from 'three';
import { SKY, SKY_PARS } from '../engine/atmosphere.js';
import { giveMatter, grain, WIND_DIR } from '../engine/matter.js';
import { seeThrough } from '../engine/see.js';
import { FIELD } from './ground.js';
import { LYING_PARS } from '../engine/field.js';
import { SNOW_ON } from './snow.js';

/**
 * world/buildingSkin.js - ONE material for every house in the city.
 *
 * Brick, stone, clapboard, slate, paint, iron, glass, gold, lamps and the rooms behind the
 * windows are all drawn by it, so the whole city is one draw. What a vertex is made of is
 * written in the vertex (buildingKit.js); what colour that is on THIS house comes from a
 * small table, one row per livery (buildLooks in buildingStyles.js). What else the shader
 * has to know of a house comes in the bottom row of its matrix, which is always 0 0 0 1
 * and so has room for four numbers: see DRAW.
 *
 * THE ROOMS are not there. Behind each pane the shader works out where the line of sight
 * would meet the walls, floor and ceiling of a box, and paints them: pictures of furniture
 * on the back wall, curtains just behind the glass, a lamp that is on or not. They slide
 * against the window as you walk by, as rooms do. What is set out in a shop window has
 * real depth: its picture says how near each thing stands, and the line of sight is
 * followed in until it meets one.
 */

/** Metres one repeat of each tiling surface covers, in the order of WALLS in tools/bake-city.py. */
const SIZES = [2.0, 2.0, 1.9, 1.3, 3.0, 2.0, 2.0, 4.0, 2.7, 2.0, 2.0, 4.0, 2.5, 1.5];
export const WALL_FILES = ['red', 'stock', 'dark', 'clink', 'ashlar', 'plaster', 'clap', 'shingle', 'concrete', 'metal', 'worn', 'slate', 'block', 'wash'];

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
  const [wallD, wallN, bitsD, bitsN, shops] = await Promise.all([
    array('d', size, true, [137, 137, 137]), array('n', Math.min(512, size), false, FLAT),
    sheet('city/bits_d.webp', true, [110, 105, 100, 1]), sheet('city/bits_n.webp', false, FLAT),
    sheet('city/shops_d.webp', true, [120, 100, 80, 0.3]),
  ]);
  return { wallD, wallN, bitsD, bitsN, shops };
}

/* ------------------------------------------------------------- the shader */

/**
 * Reads what a house says of itself (pack() in buildingBatch.js) and puts the matrix right.
 * hTurn 128 means: this one does not fade. Under 64 it is coming, from 64 on it is going, since so many hundredths of a second.
 */
const DRAW = /* glsl */`
	float hq = batchingMatrix[ 0 ].w;
	float hRow = mod( hq, 512.0 ); hq = floor( hq / 512.0 );
	float hCut = mod( hq, 16.0 ); hq = floor( hq / 16.0 );
	float hAt = mod( hq, 4.0 ), hStorey = 2.0 + floor( hq / 4.0 ) * 0.05;
	float hSeed = fract( batchingMatrix[ 1 ].w ), hTurn = floor( batchingMatrix[ 1 ].w );
	float hGone = hTurn > 127.5 ? 0.0 : ( mod( hTurn, 64.0 ) * 0.01 + uSince ) * 3.0;
	batchingMatrix[ 0 ].w = batchingMatrix[ 1 ].w = batchingMatrix[ 2 ].w = 0.0; batchingMatrix[ 3 ].w = 1.0;
`;
/** Leaves storeys out: theirs fold up into a point, and everything above comes down. */
const CUT = /* glsl */`
	float hDown = 0.0;
	if ( hTurn > 63.5 && hGone >= 1.0 ) transformed = vec3( 0.0, - 9.0, 0.0 );      // has gone
	else if ( hCut > 0.5 && aKind.z > hAt - 0.5 ) {
		if ( aKind.z < hAt + hCut - 0.5 ) transformed = vec3( 0.0, - 9.0, 0.0 );
		else { hDown = hCut * hStorey; transformed.y -= hDown; }
	}
`;

const VERT_PARS = /* glsl */`
	attribute vec4 aKind; attribute vec4 aDirt; attribute vec4 aWin; attribute float aLip;
	uniform highp sampler2D tLook;
	uniform float uSince;
	varying vec3 vPW; varying vec3 vPN; varying vec2 vU; varying vec4 vDirt; varying float vLip;
	flat varying vec4 vTint; flat varying vec4 vWin; flat varying vec4 vWho; flat varying vec2 vFade;
	${LYING_PARS}
`;
const VERT = /* glsl */`
	${CUT}
	// The foot goes on into the ground: the pavement may lie a hand higher or lower.
	float foot = position.y < 0.005 && batchingMatrix[ 3 ].y < 1.0 ? 0.24 : 0.0;
	transformed.y -= foot;
	if ( aKind.x > 40.5 ) {
		// DRIFT: as high as the snow is deep, and highest where the wind blows against the wall.
		float into = smoothstep( -0.2, 0.9, - dot( normalize( batchingMatrix[ 2 ].xz ), vec2( ${WIND_DIR.x.toFixed(3)}, ${WIND_DIR.y.toFixed(3)} ) ) );
		float heap = smoothstep( 0.25, 0.95, lyingAt( batchingMatrix[ 3 ].xz ).x ) * ( 0.34 + 0.66 * into );
		transformed.y *= transformed.y > 0.0 ? heap : 1.0; transformed.z *= 0.25 + 0.75 * heap;
		// Where only a little has fallen there is no heap yet, not a flat one.
		transformed.y -= 0.3 * ( 1.0 - smoothstep( 0.03, 0.22, heap ) );
	}
	// SNOW ON LEDGES, see aLip in buildingKit.js: how high this is over the stone it lies on.
	// Bare by a fire is -200, and a surface that is no ledge -100.
	vLip = -100.0;
	if ( aLip > 0.5 ) {
		vLip = aLip * 0.0015 * smoothstep( 0.12, 0.95, lyingAt( batchingMatrix[ 3 ].xz ).x ) * ( 0.88 + 0.12 * sin( dot( batchingMatrix * vec4( transformed, 1.0 ), vec4( 2.1, 0.0, 1.7, 0.0 ) ) ) );
		transformed.y += vLip / length( batchingMatrix[ 1 ].xyz );
	} else if ( aLip < -126.5 ) vLip = -200.0;
	else if ( aLip < -0.5 ) vLip = -0.002 * aLip * aLip * length( batchingMatrix[ 1 ].xyz );
	vec4 pw = batchingMatrix * vec4( transformed, 1.0 );
	vPW = ( modelMatrix * pw ).xyz;
	vPN = normalize( mat3( batchingMatrix ) * ( objectNormal / vec3( dot( batchingMatrix[ 0 ].xyz, batchingMatrix[ 0 ].xyz ), dot( batchingMatrix[ 1 ].xyz, batchingMatrix[ 1 ].xyz ), dot( batchingMatrix[ 2 ].xyz, batchingMatrix[ 2 ].xyz ) ) ) );
	vU = uv; vDirt = aDirt; vWin = aWin;
	{
		vec4 tint = texelFetch( tLook, ivec2( int( aKind.y + 0.5 ), int( hRow + 0.5 ) ), 0 );
		float m = aKind.x > 15.5 && aKind.x < 31.5 ? tint.a : aKind.x;
		// No two houses of one livery are quite the same colour: one got more sun, one more soot.
		if ( aKind.y < 9.5 ) tint.rgb *= ( 0.90 + 0.20 * fract( hSeed * 7.31 ) ) * ( 1.0 + ( vec3( fract( hSeed * 3.7 ), 0.5, fract( hSeed * 5.9 ) ) - 0.5 ) * 0.10 );
		vTint = vec4( tint.rgb, m );
		vWho = vec4( hSeed, aKind.z, aKind.y, aKind.w );
		// PAINTED: something was painted onto this brick once, in the colour of that slot; 2 is the picture.
		if ( m < 15.5 ) vWin = aKind.w < 7.5 ? vec4( aWin.xyz, 0.0 ) : vec4( texelFetch( tLook, ivec2( int( mod( aKind.w, 16.0 ) + 0.5 ), int( hRow + 0.5 ) ), 0 ).rgb, aKind.w > 31.5 ? 2.0 : 1.0 );
		// Brick is as long as it is, however far the wall is stretched, and runs on where storeys were left out.
		if ( m < 15.5 ) vU = vec2( uv.x, uv.y - hDown - foot ) * vec2( length( batchingMatrix[ 0 ].xyz ), length( batchingMatrix[ 1 ].xyz ) );
		else if ( m > 32.5 && m < 34.5 && determinant( mat3( batchingMatrix ) ) < 0.0 ) {
			// In a house that is its own mirror image the room is the other way round too.
			vU.x = 1.0 - uv.x; vDirt.x = aWin.x * 0.01 - aDirt.x - aDirt.z;
		}
	}
	// FADE. When another shape takes over both are drawn for a third of a second, and every
	// pixel belongs to one of them. By the clock and not by how far off the house is: who
	// stops to look must not see it half changed.
	vFade = hTurn > 127.5 ? vec2( -1.0, 2.0 ) : hTurn > 63.5 ? vec2( hGone, 2.0 ) : vec2( -1.0, hGone < 1.0 ? hGone : 2.0 );
`;
/**
 * And far off it goes the same way. Haze can only give a wall the colour of the sky behind it, and a soft
 * one; where that sky is a photograph with mountains in it, a whole street stood there as its own blurred
 * cut-out, and over the frozen lake a tower like a ghost. So the last of it is let through to the real
 * sky: in the town late, where a street may end in haze, and seen from open country soon.
 * As the trees do it (DITHER and FRINGE in trees.js): where frames are added up pixels are left out, a
 * different few each time, and where the chip keeps several samples of a pixel it is given fewer of them.
 */
const FADE = /* glsl */`
	float gThere = 1.0;
	#ifdef USE_FOG
	{
		float lo = mix( 0.45, 0.84, uTown ), fz = ( smoothstep( fogNear, fogFar, length( vFogDir ) ) - lo ) / ( mix( 0.86, 1.0, uTown ) - lo );
		fz = max( fz, ( length( vFogDir ) / uEdge - 0.84 ) / 0.16 );      // nor does one stand behind the town across the sand: farTown.js
		if ( fz > 0.0 ) {
			float fn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + 5.588238 * uSeeTurn, vec2( 0.06711056, 0.00583715 ) ) ) );
			#if defined( texture ) || ! defined( ALPHA_TO_COVERAGE )
				if ( fz > fn ) discard;
			#else
				gThere = 1.0 - fz + ( fn - 0.5 ) * 0.25;
				if ( gThere < 0.1 ) discard;
			#endif
		}
	}
	#endif
	if ( vFade.x > -0.5 || vFade.y < 1.5 ) {
		float ft = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + 5.588238 * uSeeTurn, vec2( 0.06711056, 0.00583715 ) ) ) );
		if ( ft < vFade.x || ft >= vFade.y ) discard;
	}
`;

/**
 * WHAT THE WINTER HAS LAID ON IT. Snow lies on what faces the sky, has a thickness on every
 * ledge (vLip), slides off slates in slabs, is blown against the foot of the walls that
 * stand in the wind and a little into their rough stones, and after dark has the colour of
 * the window above it. It never lies on glass, nor where a fire keeps the chimney warm.
 */
const SNOWED = /* glsl */`
	float gSn = 0.0;               // how much of this pixel is snow
	vec3 gTip = vec3( 0.0 );       // which way it bends the light, in the world
	void snowed( float m, float seed, vec3 wn, float lipW, inout vec3 c ) {
		if ( vLip < -150.0 ) return;
		float much = clamp( uSnow, 0.0, 1.0 ), up = wn.y, px = distance( vPW, cameraPosition ) * 0.0016;
		bool lies = up > 0.6;
		vec2 p = lies ? vPW.xz : vec2( vPW.x + vPW.z, vPW.y );
		vec4 a = textureLod( tNoise, p * 0.23 + 0.17, max( 0.0, log2( px * 90.0 ) ) );
		#ifdef LEAN
		vec4 b = a;
		#else
		vec4 b = textureLod( tNoise, p * 1.45 + seed, max( 0.0, log2( px * 560.0 ) ) );
		#endif
		float r = a.a * 0.6 + b.a * 0.4 - 0.5;
		// What faces the sky, and further round the more has fallen; but not what has a roof over it.
		float from = mix( 1.15, 0.42, sqrt( much ) );
		float sn = smoothstep( 0.0, 0.10, much ) * smoothstep( from, from + 0.20, up + r * 0.55 ) * smoothstep( 0.30, 0.58, vDirt.x + r * 0.4 );
		float there = smoothstep( 0.10, 0.45, much );
		if ( m > 40.5 ) sn = 1.0;
		if ( m > 34.5 && m < 35.5 ) {
			// Out of the picture of parts. Leaves and twigs carry it in tufts, iron in its curls.
			// Doors and shutters, which are in there too, carry none.
			float face = gN.y + ( b.a - 0.5 ) * 0.7;
			if ( vU.y < 0.4355 ) sn = max( sn, there * 0.94 * smoothstep( 0.50, 0.68, face + ( a.a - 0.5 ) * 0.4 ) * step( -0.5, up ) );
			else if ( vU.x > 0.7505 && vU.x < 0.94 ) sn = max( sn, there * 0.9 * smoothstep( 0.64, 0.78, gN.y + ( b.a - 0.5 ) * 0.25 ) * step( -0.5, up ) );
		} else if ( m > 10.5 && m < 11.5 && up > 0.15 && up < 0.97 && vLip < -90.0 ) {
			// SLATE is smooth, and lets go of it in slabs. What has not gone yet ends in a torn edge.
			float x = vU.x, v = vU.y;
			float l = textureLod( tNoise, vec2( x * 0.085 + seed * 3.0, seed * 7.1 ), 0.0 ).a, k = textureLod( tNoise, vec2( x * 0.41, seed * 5.3 ), 0.0 ).b;
			if ( up > 0.6 ) {
				float e = v - ( ( l - 0.34 ) * 3.6 + ( k - 0.5 ) * 0.9 + ( b.a - 0.5 ) * 0.10 );
				float slab = smoothstep( 0.0, 0.025 + px, e ) * there;
				c *= 1.0 - 0.45 * there * smoothstep( -0.10, 0.0, e ) * ( 1.0 - slab );      // its shadow on the slates
				gTip = vec3( wn.x, -0.25, wn.z ) * 1.6 * slab * ( 1.0 - smoothstep( 0.03, 0.15, e ) );      // and the face of the break
				sn = max( slab, there * 0.5 * smoothstep( 0.56, 0.70, b.a * 0.6 + a.b * 0.5 ) );
			} else {
				// Too steep to lie. It clings in patches, and what comes down stays in the gutter.
				float pile = smoothstep( -0.04, 0.05, 0.16 + 0.55 * l + ( b.a - 0.5 ) * 0.16 - v );
				sn = there * max( pile, 0.85 * smoothstep( 0.50, 0.66, a.a * 0.55 + b.a * 0.40 + 0.12 * k + 0.10 * ( 1.0 - clamp( v, 0.0, 1.0 ) ) ) );
				gTip = vec3( 0.0, 0.55, 0.0 ) * pile;
			}
		}
		if ( up < 0.6 && up > -0.3 && m < 32.5 ) {
			// BLOWN. What stands in the wind has a drift at its foot and some of it in its joints.
			float into = smoothstep( 0.10, 0.90, - dot( wn.xz, vec2( ${WIND_DIR.x.toFixed(3)}, ${WIND_DIR.y.toFixed(3)} ) ) );
			float high = there * ( 0.13 + 0.07 * much + into * 0.16 * much * a.a + 0.05 * ( b.a - 0.5 ) );
			float d = high - vPW.y, drift = smoothstep( - px, 0.05 + px, d );
			drift *= smoothstep( 0.10, 0.62, there + r * 0.8 );        // and a first thin one comes in patches
			gTip += vec3( 0.0, 1.1, 0.0 ) * drift;
			sn = max( sn, drift );
			#ifndef LEAN
			if ( m < 15.5 ) sn = max( sn, there * into * smoothstep( 0.36, 0.64, a.a ) * ( 0.44 * smoothstep( 0.55, 0.73, gN.y + ( b.a - 0.5 ) * 0.18 ) + 0.07 ) );
			#endif
		}
		if ( vLip > -90.0 && up < 0.6 ) {
			// The edge of what lies on the ledge: it hangs over a little, and nowhere ends in a line.
			float lip = smoothstep( 0.05, 0.60, there + r * 0.8 ) * smoothstep( - lipW, lipW, vLip - ( b.a - 0.42 ) * 0.045 * much );
			gTip += vec3( 0.0, 0.9, 0.0 ) * lip * smoothstep( 0.0, 0.06, vLip );
			sn = max( sn, lip );
		}
		// Steps are trodden, in the middle.
		if ( lies && vWin.y > 0.5 && m < 15.5 && vWin.w < 0.5 ) sn *= 1.0 - 0.80 * there * smoothstep( 0.62, 0.20, abs( vU.x ) + r * 1.3 );
		#ifndef LEAN
		gTip += vec3( a.r + b.r - 1.0, 0.0, a.g + b.g - 1.0 ) * 0.8;
		#endif
		vec3 s = ${SNOW_ON} * ( 0.95 + 0.12 * b.b ) * mix( vec3( 0.76, 0.87, 1.0 ), vec3( 1.01 ), clamp( 0.25 + 1.1 * a.a, 0.0, 1.0 ) );
		c = mix( c, s, sn );
		gR = mix( gR, 0.62, sn ); gO = mix( gO, max( gO, 0.80 ), sn * 0.8 ); gN = mix( gN, vec3( 0.5, 0.5, 1.0 ), sn );
		gSheen *= 1.0 - sn; gGlow *= 1.0 - sn;
		if ( uNightP > 0.01 && sn > 0.01 && m < 32.5 && vWin.w < 0.5 ) {
			// Somebody is at home up there. The same dice as the window's own: see MAP and roomAt().
			vec3 warm = vec3( 1.0, 0.60, 0.27 ) * vWin.y / 255.0;
			if ( vWin.x > 0.5 ) {
				float die = vWin.z + floor( seed * 97.0 ) + vWho.y * 5.0, life = vWho.w < 7.5 ? vWho.w : 0.0, k1 = h1( die * 0.71 + 4.1 ), k2 = h1( die * 0.13 + 9.2 );
				warm = ( k2 < 0.72 ? vec3( 1.25, 0.60, 0.21 ) : k2 < 0.9 ? vec3( 1.1, 0.78, 0.48 ) : vec3( 0.50, 0.68, 1.0 ) ) * ( 0.45 + 1.05 * fract( k1 * 17.0 ) )
					* step( 1.0 - ( life > 0.5 ? 0.50 : 0.46 ) * min( 1.0, uNightP * 1.4 ) - ( life > 0.5 && life < 1.5 ? 0.22 : life > 3.5 ? 0.0 : 0.05 ), k1 ) * 0.9;
			}
			gGlow += s * warm * uNightP * sn * 0.75;
		}
		gSn = sn;
	}
`;

const FRAG_PARS = /* glsl */`
	precision highp sampler2DArray;
	uniform sampler2DArray tWallD; uniform sampler2DArray tWallN;
	uniform sampler2D tBitsD; uniform sampler2D tBitsN; uniform sampler2D tShops;
	varying vec3 vPW; varying vec3 vPN; varying vec2 vU; varying vec4 vDirt; varying float vLip;
	flat varying vec4 vTint; flat varying vec4 vWin; flat varying vec4 vWho; flat varying vec2 vFade;
	uniform float uTown;           // how much of the sky over it is the town's own
	uniform float uEdge;           // and how far off the painted one begins
	uniform float uTime; uniform float uWet; uniform float uSnow; uniform float uNightP;
	uniform float uThru;           // light that comes THROUGH cloth and leaves; 0 only when a check wants to see what it does
	vec3 gGlow = vec3( 0.0 );      // light that comes out of it
	vec3 gN = vec3( 0.5, 0.5, 1.0 );
	float gGlass = 0.0;
	float gSheen = 0.0;            // how much of a mirror it is besides
	float gR = 0.9; float gO = 1.0;
	const float SIZE[14] = float[14]( ${SIZES.map((v) => v.toFixed(2)).join(', ')} );
	float h1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
	float h2( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 9751.33 ); }
	${SNOWED}
	vec4 bitAt( vec4 r, vec2 q ) {
		return texture( tBitsD, vec2( ( r.x + r.z * clamp( q.x, 0.01, 0.99 ) ) / 2048.0, 1.0 - ( r.y + r.w * ( 1.0 - clamp( q.y, 0.01, 0.99 ) ) ) / 1024.0 ) );
	}
#ifndef USE_FOG
	${SKY_PARS}
#endif

	/** What is sold here. 0 bread, 1 books, 2 hats, 3 flowers, 4 iron, 5 a shave, 6 fish, 7 tea; 10 is a pub. */
	float trade( float seed, float life ) { return life > 4.5 ? 10.0 : floor( seed * 8.0 ); }
	/** The back wall of such a shop, six metres of it. */
	vec4 wares( float what, vec2 q ) {
		float i = what > 7.5 ? 7.0 : what;
		q.x = abs( fract( q.x / 12.0 ) * 2.0 - 1.0 );      // and the same again, the other way round
		return texture( tShops, vec2( ( 4.0 + mod( i, 4.0 ) * 512.0 + 504.0 * q.x ) / 2048.0, 1.0 - ( 3.0 + floor( i / 4.0 ) * 224.0 + 218.0 * ( 1.0 - clamp( q.y / 2.6, 0.0, 1.0 ) ) ) / 1024.0 ) );
	}
	/**
	 * What is set out in the window: a picture three metres wide whose alpha says how near
	 * each thing stands to the glass. s: where the line of sight passes the pane, in metres;
	 * k: how far it moves for every metre it goes in. Returns what it meets and whether.
	 */
	vec4 setOut( vec2 s, vec2 k, float what ) {
		vec2 o = vec2( ( 2.0 + mod( what, 4.0 ) * 512.0 ) / 2048.0, 1.0 - ( 452.0 + floor( what / 4.0 ) * 258.0 + 254.0 ) / 1024.0 ), z = vec2( 508.0 / 3.0 / 2048.0, 254.0 / 1.5 / 1024.0 );
		vec2 gx = dFdx( s ) * z, gy = dFdy( s ) * z;
		vec4 c = vec4( 0.0 );
		#ifdef LEAN
		const int N = 1;
		#else
		const int N = 9;
		#endif
		for ( int i = 0; i < N; i++ ) {
			float t = 0.10 + 0.84 * ( float( i ) + 0.5 ) / float( N );
			vec2 q = s + k * t;
			if ( q.y < 0.0 || q.y > 1.48 ) continue;
			q.x = clamp( abs( fract( q.x / 6.0 ) * 2.0 - 1.0 ), 0.004, 0.996 ) * 3.0;
			vec4 b = textureGrad( tShops, o + q * z, gx, gy );
			// 0.28 is at the back, 1 at the glass.
			if ( b.a > 0.2 && 0.10 + ( 1.0 - b.a ) * 1.18 < t + 0.05 ) { c = vec4( b.rgb * ( 0.55 + 0.45 * b.a ), 1.0 ); if ( what == 6.0 ) c.rgb *= mix( vec3( 0.20, 0.27, 0.28 ), vec3( 0.8 ), smoothstep( 0.46, 0.70, q.y ) ); break; }
		}
		return c;
	}

	/**
	 * The room behind a pane. at: where on the pane, in metres from the room's own
	 * corner; d: the line of sight, x to the right, y up, z inwards.
	 */
	vec3 roomAt( vec2 at, vec3 d, vec2 wh, float die, bool shop, float life, float on, float what ) {
		bool pub = what > 9.5;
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
		if ( shop ) lampC = pub ? vec3( 1.0, 0.56, 0.22 ) : what == 6.0 ? vec3( 0.95, 0.90, 0.78 ) : vec3( 1.0, 0.76, 0.46 );
		if ( life > 0.5 && ! pub ) lampC = mix( vec3( 1.0, 0.86, 0.66 ), vec3( 0.86, 0.95, 1.0 ), k2 );
		vec3 wall = mix( vec3( 0.62, 0.56, 0.46 ), k0 < 0.3 ? vec3( 0.34, 0.44, 0.42 ) : k0 < 0.6 ? vec3( 0.62, 0.42, 0.30 ) : vec3( 0.66, 0.63, 0.57 ), 0.8 );
		if ( shop ) wall = pub ? vec3( 0.20, 0.11, 0.06 ) : what == 6.0 ? vec3( 0.36, 0.41, 0.42 ) : wall * 0.72;
		if ( life > 0.5 && life < 2.5 ) wall = mix( vec3( 0.42, 0.42, 0.40 ), vec3( 0.30, 0.22, 0.17 ), step( 1.5, life ) * k0 );
		vec3 c = wall;
		vec3 lamp = vec3( wh.x * ( 0.35 + 0.3 * k0 ), wh.y - ( shop ? 0.25 : 0.55 ), deep * 0.5 );
		float ao = 1.0;
		if ( t == t3.z ) {
			vec2 q = p.xy;
			if ( shop ) {
				vec4 s = wares( what, q );
				if ( q.y < 2.6 && ( life < 0.5 || life > 1.5 ) ) c = mix( c, s.rgb * ( what == 6.0 ? 0.55 : 0.9 ), smoothstep( 0.12, 0.26, s.a ) );
			} else {
				vec4 s = bitAt( vec4( 2.0 + floor( k2 * 7.99 ) * 256.0, 386.0, 252.0, 188.0 ), vec2( fract( q.x / 4.0 + k0 ), q.y / 3.0 ) );
				if ( q.y < 3.0 ) c = mix( c, s.rgb, smoothstep( 0.3, 0.6, s.a ) );
			}
			ao = smoothstep( -0.3, 0.5, min( q.x, wh.x - q.x ) );
		} else if ( t == t3.y ) {
			if ( d.y > 0.0 ) {
				c = vec3( 0.60 );
				if ( ( shop && ! pub ) || ( life > 0.5 && life < 2.5 ) ) { vec2 g = abs( fract( p.xz / vec2( 1.5, 1.2 ) ) - 0.5 ); gGlow += lampC * on * step( max( g.x - 0.10, g.y - 0.38 ), 0.0 ) * 2.0; }
			} else { float b = fract( p.x * 7.0 ); c = vec3( 0.30, 0.19, 0.11 ) * ( 0.8 + 0.4 * h1( floor( p.x * 7.0 ) ) ) * smoothstep( 0.0, 0.06, b ); ao = 0.8; }
		} else {
			c *= 0.9;
			// A door, or a picture: something to tell the side walls from nothing.
			if ( ! shop && abs( p.z - deep * 0.62 ) < 0.45 && p.y < 2.1 ) c = vec3( 0.46, 0.40, 0.33 ) * ( abs( p.z - deep * 0.62 ) < 0.38 ? 1.0 : 1.35 );
			if ( shop && p.y < 2.6 && ( life < 0.5 || life > 1.5 ) ) { vec4 s = wares( what, vec2( p.z + 1.4, p.y ) ); c = mix( c, s.rgb * 0.8, smoothstep( 0.12, 0.26, s.a ) ); }
			ao = smoothstep( -0.4, 0.6, min( p.z, deep - p.z ) );
		}
		// Daylight falls in through the window and runs out toward the back.
		vec3 day = uSkyL * ( 0.44 * exp( - p.z * 0.8 ) + 0.04 ) * ( 0.5 + 0.5 * ao );
		vec3 L = lamp - p;
		float near = 1.0 / ( 0.55 + dot( L, L ) * 0.42 );
		vec3 lit = lampC * on * ( near * ( shop ? 2.0 : 1.9 ) + ( shop ? 0.22 : 0.16 ) ) * ( shop ? 0.50 + 1.37 * uNightP : 1.0 ) * ( 0.4 + 0.6 * ao );
		c *= day + lit;
		// The lamp itself: a shade hanging from the ceiling.
		if ( ! shop && ( life < 0.5 || life > 2.5 ) ) {
			float tl = dot( lamp - a, d );
			vec3 q = a + d * tl - lamp;
			float r = length( q * vec3( 1.0, 1.35, 1.0 ) );
			if ( tl < t && on > 0.5 ) { float s = smoothstep( 0.20, 0.17, r ); c = mix( c, lampC * ( on * 2.6 + 0.12 ), s ); c += lampC * on * 0.22 * exp( - r * 4.0 ); }
		}
		return c;
	}

	/** Curtains, a net, a blind: whatever hangs just inside. rgb and how much it hides. */
	vec4 drapes( vec2 at, vec2 q, float die, float life ) {
		if ( ( life > 1.5 && life < 2.5 ) || life > 3.5 ) return vec4( 0.0 );
		bool desk = life > 0.5 && life < 1.5;
		float k = h1( die * 0.53 + 2.3 ) * ( desk ? 0.5 : 1.0 ) + ( desk ? 0.70 : 0.0 ), g = h1( die * 0.91 + 6.1 ), w = h1( die * 0.29 + 8.8 );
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
		float m = vTint.a, seed = vWho.x, lipW = fwidth( vLip );
		vec3 wn = normalize( vPN );
		gO = vDirt.x;
		if ( m < 15.5 ) {
			int L = int( m + 0.5 );
			vec2 w = vU + vec2( floor( seed * 97.0 ) * 0.31, 0.0 );
			vec3 uvw = vec3( w / SIZE[ L ], float( L ) );
			vec4 t, n;
			#ifndef LEAN
			if ( L == 5 || L == 8 ) {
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
			#ifndef LEAN
			vec4 f = texture( tNoise, w * 0.083 + seed );
			vec4 g = texture( tNoise, w * vec2( 0.61, 0.57 ) + 0.3 );
			c *= 0.84 + 0.18 * f.b + 0.14 * g.a;
			// One brick in a while was fired harder than its neighbours.
			c = mix( c, c * vec3( 1.05, 0.99, 0.94 ), f.a * 0.6 );
			#else
			vec4 f = vec4( 0.5 ), g = vec4( 0.5 );
			#endif
			c *= vTint.rgb;
			#ifndef LEAN
			if ( L < 4 || L == 10 || L == 13 ) {
				// The bond: every sixth course lies with its heads out, and draws a line along the wall.
				float cy = w.y / 0.405, cp = fwidth( cy ), cq = abs( fract( cy ) - 0.5 );
				c *= 1.0 - 0.17 * mix( smoothstep( 0.415 - cp, 0.425 + cp, cq ), 0.16, smoothstep( 0.25, 0.7, cp ) );
				if ( vWho.z > 7.5 && vWho.z < 8.5 ) {
					// Nobody paid for this side, and everybody has been at it: whole pieces built up anew,
					// toothed into the old wall course by course, in whatever brick was going.
					vec2 cell = vec2( 3.3, 2.9 ), id = floor( ( w + seed * 40.0 ) / cell ), q = ( w + seed * 40.0 ) - id * cell;
					float r0 = h2( id + seed ), r1 = h2( id + 5.3 ), r2 = h2( id + 9.1 );
					vec2 sz = vec2( 0.5 + 1.1 * r1, 0.4 + 0.9 * r2 ), e = abs( q - cell * 0.5 - vec2( ( r2 - 0.5 ) * 0.8, 0.0 ) ) - sz;
					e.x += step( 0.5, fract( w.y / 0.135 ) ) * 0.11;
					float in_ = step( r0, 0.42 ) * ( 1.0 - smoothstep( 0.0, 0.02 + fwidth( w.x ), max( e.x, e.y ) ) );
					vec3 other = r1 < 0.35 ? vec3( 1.30, 1.22, 1.14 ) : r1 < 0.7 ? vec3( 0.70, 0.72, 0.76 ) : vec3( 1.16, 1.00, 0.88 );
					c *= mix( vec3( 1.0 ), other, in_ );
					// And it was built in lifts, each from another load.
					c *= 0.90 + 0.20 * h1( floor( w.y / 1.62 + 0.3 * f.b ) + seed * 31.0 );
					// Lime that the rain has washed out of the joints.
					float lime = smoothstep( 0.60, 0.86, texture( tNoise, vec2( w.x * 0.33 + seed, w.y * 0.06 ) ).a ) * smoothstep( 0.35, 0.7, g.b );
					c = mix( c, vec3( 0.42, 0.40, 0.37 ), lime * 0.13 );
				}
			}
			#endif
			if ( vWin.w > 0.5 ) {
				// Paint goes first where the brick is hardest, and the joints keep it longest.
				float cover = smoothstep( 0.18, 0.66, f.a * 0.55 + g.a * 0.35 + ( 1.0 - n.a ) * 0.5 );
				if ( vWin.w > 1.5 ) {
					vec2 q = clamp( ( w - vec2( floor( seed * 97.0 ) * 0.31, 0.0 ) - vec2( 2.0, 3.55 ) ) / 2.6, 0.0, 1.0 );
					vec3 pic = textureGrad( tBitsD, vec2( ( 942.0 + 6.0 + 84.0 * q.x + trade( seed, 0.0 ) * 96.0 ) / 2048.0, 1.0 - ( 768.0 + 90.0 - 84.0 * q.y ) / 1024.0 ), vec2( 0.0005, 0.0 ), vec2( 0.0, 0.001 ) ).rgb;
					cover *= smoothstep( 0.05, 0.16, max( pic.r, max( pic.g, pic.b ) ) );
				}
				c = mix( c, vWin.rgb * ( 0.45 + 0.55 * dot( t.rgb, vec3( 1.33 ) ) ), cover * 0.66 );
			}
			// By lamplight and in the rain brick is brown. Left alone it goes red as a toy.
			c = mix( c, vec3( dot( c, vec3( 0.34, 0.50, 0.16 ) ) ) * vec3( 1.04, 1.0, 0.95 ), 0.14 + 0.22 * uNightP + 0.16 * uWet * ( 1.0 - uNightP ) );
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
			// Under iron the streak is rust: see rust() in buildingKit.js.
			diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.19, 0.078, 0.030 ) * ( 0.65 + 0.7 * g.b ), vDirt.w * smoothstep( 0.30, 0.78, run * 0.75 + vDirt.w * 0.42 ) * 0.74 );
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
			float die = vWin.z + floor( seed * 97.0 ) + vWho.y * 5.0, life = vWho.w, what = shop ? ( life > 1.5 && life < 2.5 ? floor( h1( die * 0.31 ) * 7.999 ) : trade( seed, life ) ) : 0.0;
			bool open = shop && ( life < 0.5 || life > 4.5 );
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
				float on = shop ? 1.0 : step( 1.0 - ( life > 0.5 ? 0.50 : 0.46 ) * min( 1.0, uNightP * 1.4 ) - ( life > 0.5 && life < 1.5 ? 0.22 : life > 3.5 ? 0.0 : 0.05 ), h1( die * 0.71 + 4.1 ) );
				if ( shop ) {
					// What is set out in the window stands on a shelf as high as the sill.
					if ( life < 0.5 && vDirt.y < 0.15 ) { dr = setOut( vec2( at.x + floor( seed * 31.0 ) * 0.4, vU.y * span.y - 0.02 ), d.xy / max( d.z, 0.12 ), what ); dr.rgb *= 0.50 + uSkyL * 0.42 + 0.42 * uNightP; }
				} else {
					vec2 s = d.xy / d.z * 0.10;
					dr = drapes( at + s, clamp( vU + s / max( span, 0.3 ), 0.0, 1.0 ), die, life );
					// By day the cloth is lit from outside; at night the lamp shines through its weave.
					dr.rgb *= uSkyL * 0.30 + uThru * on * vec3( 1.25, 0.58, 0.18 ) * ( 0.30 + 0.90 * fract( h1( die * 0.71 + 4.1 ) * 17.0 ) );
				}
				room = dr.a < 0.995 ? roomAt( at, d, wh, die, shop, life, on, what ) : vec3( 0.0 );
				room = mix( room, dr.rgb, dr.a );
			}
			#else
			// The smallest phones get a picture hung a little way in, for one read of the sheet.
			{
				float on = shop ? 1.0 : step( 1.0 - 0.5 * uNightP, h1( die * 0.71 + 4.1 ) );
				vec2 s = at + d.xy / max( d.z, 0.2 ) * ( shop ? 1.6 : 0.1 );
				if ( shop ) {
					vec4 b = wares( what, s ), f = open && vDirt.y < 0.15 ? setOut( vec2( at.x, vU.y * span.y - 0.02 ), d.xy / max( d.z, 0.3 ), what ) : vec4( 0.0 );
					vec3 wall = mix( vec3( 0.44, 0.38, 0.29 ), vec3( 0.34, 0.38, 0.36 ), step( 0.5, h1( die * 0.37 + 1.7 ) ) );
					room = mix( s.y < 0.12 ? vec3( 0.16, 0.10, 0.06 ) : mix( wall, b.rgb * 0.75, step( 0.2, b.a ) * step( s.y, 2.6 ) ), f.rgb, f.a ) * vec3( 1.0, 0.86, 0.66 ) * ( 0.55 + 0.55 * uNightP );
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
			float tx = length( fwidth( vU ) * vec2( 2048.0, 1024.0 ) ), px = max( tx, 1.0 );
			// Leaves are no veil: they stay leaves.
			bool leaf = vU.x < 0.1855 && vU.y < 0.4355;
			#if defined( texture ) || ! defined( ALPHA_TO_COVERAGE )
				// Close by, iron has an edge. Further off a railing is a veil: columns of the
				// screen by turns, which is what bars come down to.
				float gp = mod( floor( gl_FragCoord.x ), 4.0 );
				float di = gp < 0.5 ? 0.14 : gp < 1.5 ? 0.62 : gp < 2.5 ? 0.30 : 0.80;
				if ( t.a * 1.15 < ( leaf ? 0.40 : mix( 0.45, di, smoothstep( 1.6, 3.2, px ) ) ) ) discard;
			#else
				// With several samples to a pixel the edge may be as soft as the pixel is wide, and the veil as thin as it is.
				float edge = clamp( ( t.a - ( leaf ? 0.35 : 0.39 ) ) * clamp( 2.0 / max( tx, 1e-3 ), 1.6, 12.0 ) + 0.5, 0.0, 1.0 );
				gThere = min( gThere, leaf ? edge : mix( edge, t.a * 1.15, smoothstep( 1.6, 3.2, px ) ) );
				if ( gThere < 0.1 ) discard;
			#endif
			vec4 n = texture( tBitsN, vU );
			diffuseColor.rgb = t.rgb * vTint.rgb;
			gN = n.rgb; gR = clamp( n.b, 0.2, 1.0 ); gO *= n.a;
			diffuseColor.rgb *= mix( 0.62, 1.0, smoothstep( 0.0, 0.7, vPW.y ) );
			// A leaf is thin: what falls on it comes out again greener, on the shady side too.
			if ( leaf ) gGlow = t.rgb * vec3( 0.75, 1.0, 0.30 ) * uSkyL * 0.16 * uThru;
		} else if ( m < 36.5 ) {
			// Canvas: two colours by turns, bleached along the top.
			float px = fwidth( vU.x ) / 0.24, u = vU.x / 0.48;
			float s = abs( fract( u ) - 0.5 ) * 2.0;
			s = smoothstep( 0.5 - px, 0.5 + px, s );
			vec3 c = fract( seed * 11.0 ) < 0.25 ? vTint.rgb : mix( vTint.rgb, vec3( 0.74, 0.71, 0.63 ), s );
			vec4 g = texture( tNoise, vU * vec2( 0.3, 0.7 ) + seed );
			diffuseColor.rgb = c * ( 0.78 + 0.3 * g.b ) * mix( 1.0, 0.72, ( 1.0 - vU.y ) * g.a * 0.6 );
			gR = 0.95;
			gGlow = diffuseColor.rgb * uSkyL * ( wn.y < 0.0 ? 0.35 : 0.0 ) * uThru;     // the sun through the cloth
		} else if ( m > 40.5 ) {
			diffuseColor.rgb = ${SNOW_ON}; gR = 0.62;
		} else if ( m > 39.5 ) {
			// Gold leaf: its colour is the sky's, seen through gold.
			diffuseColor.rgb = vec3( 0.62, 0.40, 0.10 ) * ( 0.75 + 0.25 * texture( tNoise, vPW.xy * 0.7 + vPW.z * 0.5 ).b );
			gR = 0.34; gSheen = 0.45;
		} else if ( m > 38.5 ) {
			// A wall of mirror glass: hardly any of it is its own colour.
			vec2 e = vU * vec2( vWin.x, 1.0 ), q = abs( fract( e ) - 0.5 ), px = fwidth( e );
			float seam = max( smoothstep( 0.5 - 0.018 - px.x, 0.5 - 0.010, q.x ), smoothstep( 0.5 - 0.022 - px.y, 0.5 - 0.012, q.y ) ) / ( 1.0 + 4.0 * max( px.x, px.y ) );
			float lit = step( 0.80, h2( floor( e ) + vWin.z + vWho.y * 7.0 + seed * 50.0 ) ) * uNightP;
			diffuseColor.rgb = vTint.rgb * 0.12 * vDirt.x;
			gGlow = vec3( 1.0, 0.84, 0.60 ) * 0.34 * lit * ( 1.0 - seam ) * vDirt.x;
			gR = 0.3; gSheen = mix( 0.86, 0.10, seam ) * ( 0.55 + 0.45 * vDirt.x );
		} else if ( m > 37.5 ) {
			// The sign of the trade: one of eleven pictures in a row.
			vec4 t = texture( tBitsD, vU + vec2( trade( seed, vWho.w ) * 96.0 / 2048.0, 0.0 ) );
			diffuseColor.rgb = t.rgb; gR = 0.45; gGlow = t.rgb * 0.25 * uNightP;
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
			if ( uSnow > 0.01 && ( m < 36.5 || m > 38.5 ) ) snowed( m, seed, wn, lipW, diffuseColor.rgb );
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
	if ( vTint.a < 15.5 && gSn < 0.5 ) {${grain('vPW', 'vPN', '2.60', '0.75')}}
	gRough = mix( gRough, gRough * 0.35 + 0.10, uWet * ( 1.0 - gSn ) * smoothstep( -0.5, 0.5, normalize( vPN ).y ) );
	// Snow is round where stone has an edge, and lies in soft waves.
	if ( gSn > 0.01 ) normal = normalize( normal + ( viewMatrix * vec4( gTip, 0.0 ) ).xyz * gSn );
`;

/** The sky in the glass, and the houses across the street in front of the sky. */
const DISPLAY = /* glsl */`
	if ( gGlass > 0.02 || gSheen > 0.02 ) {
		vec3 vd = normalize( vPW - cameraPosition ), wn = normalize( vPN );
		bool all = gSheen > 0.02;
		vec2 span = all ? vec2( 4.4, 3.5 ) : vDirt.zw * 10.0;
		// Old glass is never flat, and no two panes hang quite alike.
		vec2 pane = floor( vU * vec2( max( 1.0, mod( vWin.w, 8.0 ) ), max( 1.0, mod( floor( vWin.w / 8.0 ), 8.0 ) ) ) ) + ( all ? 0.0 : vWin.z ) + vWho.y * 3.0;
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
			// Each of them has windows of its own width, and storeys of its own height.
			float kw = h1( lot + 5.0 ), kh = h1( lot + 6.0 );
			vec2 q = vec2( fract( s / 11.0 ) * ( kw < 0.5 ? 4.0 : 5.0 ), o.y / ( 2.9 + 0.8 * kh ) + 0.1 ), b = abs( fract( q ) - vec2( 0.5, 0.48 ) ), bs = vec2( 0.06, 0.045 ) + 17.0 / away * 0.0035;
			float win = ( 1.0 - smoothstep( 0.17 + 0.05 * kh - bs.x, 0.17 + 0.05 * kh + bs.x, b.x ) ) * ( 1.0 - smoothstep( 0.27 - bs.y, 0.27 + bs.y, b.y ) );
			float ledge = 1.0 - smoothstep( 0.0, 1.0, abs( tall - 0.7 - o.y ) );
			vec3 face = sk * mix( vec3( 0.44, 0.31, 0.26 ), vec3( 0.55, 0.50, 0.44 ), h1( lot + 8.0 ) ) * ( 1.0 + 0.35 * ledge ) * ( 0.75 + 0.25 * smoothstep( 0.0, 0.05, fract( s / 11.0 ) ) );
			face = mix( face, sk * 0.30 + vec3( 1.0, 0.62, 0.28 ) * 0.26 * uNightP * step( 0.66, h2( floor( q ) + lot * 3.0 ) ), win * 0.62 );
			sk = mix( sk, face, row * ( 1.0 - smoothstep( 90.0, 200.0, 17.0 / away ) ) );
		}
		#endif
		float fr = 0.22 + 0.76 * pow( 1.0 - min( 1.0, abs( dot( vd, wn ) ) ), 4.0 );
		// Some of the oldest panes in town have turned violet in the sun, and nobody would change them.
		if ( ! all && vWho.w > 2.5 && vWho.w < 3.5 && h1( floor( vWho.x * 89.0 ) ) < 0.55 && h2( pane + 1.3 ) < 0.07 ) { sk *= vec3( 0.92, 0.80, 1.0 ); gl_FragColor.rgb *= vec3( 0.86, 0.70, 0.94 ); }
		if ( all ) gl_FragColor.rgb = vTint.a > 39.5 ? gl_FragColor.rgb * 0.75 + sk * vec3( 1.0, 0.70, 0.24 ) * gSheen : mix( gl_FragColor.rgb, sk * vec3( 0.74, 0.86, 0.94 ), gSheen * ( 0.72 + 0.28 * fr ) );
		else gl_FragColor.rgb = mix( gl_FragColor.rgb, sk, gGlass * fr );
	}
`;

/**
 * @param {object} tex     what loadCity() gave
 * @param {{data:Float32Array, n:number}} looks  from buildLooks()
 * @returns {{material:THREE.Material, depth:THREE.Material, since:{value:number}}}
 *   since: seconds since the list of what is drawn was made
 */
export function createSkin(tex, looks, night) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, alphaToCoverage: true });
  const table = new THREE.DataTexture(looks.data, 16, looks.n, THREE.RGBAFormat, THREE.FloatType);
  table.magFilter = table.minFilter = THREE.NearestFilter;
  table.needsUpdate = true;
  const since = { value: 9 }, town = { value: 1 };
  const uniforms = { ...FIELD, ...SKY, uThru: { value: 1 }, uNightP: night, uSince: since, uTown: town, uEdge: EDGE, tLook: { value: table }, tWallD: { value: tex.wallD }, tWallN: { value: tex.wallN }, tBitsD: { value: tex.bitsD }, tBitsN: { value: tex.bitsN }, tShops: { value: tex.shops } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <batching_vertex>', `#include <batching_vertex>\n${DRAW}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
    let f = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define EMEEM_HOUSE`)
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${FRAG_PARS}`)
      .replace('#include <clipping_planes_fragment>', FADE)
      .replace('#include <map_fragment>', MAP)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <opaque_fragment>', 'outgoingLight = outgoingLight * ( 1.0 - gGlass * 0.9 ) + gGlow;\ndiffuseColor.a = min( gThere, 1.0 );\n#include <opaque_fragment>')
      .replace('#include <fog_fragment>', `${DISPLAY}\n#include <fog_fragment>`);
    shader.fragmentShader = giveMatter(f);
  };
  mat.customProgramCacheKey = () => 'emeem-house';
  // A house between the camera and the hand opens up around the hand.
  seeThrough(mat);

  // Its shadow has to lose the same storeys, and railings are holes in a sheet.
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.tBitsD = uniforms.tBitsD; shader.uniforms.uSince = since;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aKind;\nuniform float uSince;\nvarying vec3 vCard;')
      .replace('#include <batching_vertex>', `#include <batching_vertex>\n${DRAW}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CUT}\nvCard = vec3( uv, aKind.x );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tBitsD;\nvarying vec3 vCard;')
      .replace('#include <map_fragment>', 'if ( abs( vCard.z - 35.0 ) < 0.5 && texture2D( tBitsD, vCard.xy ).a < 0.4 ) discard;');
  };
  depth.customProgramCacheKey = () => 'emeem-house-depth';
  return { material: mat, depth, since, town };
}
