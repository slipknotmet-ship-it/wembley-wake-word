import * as THREE from 'three';
import { MATTER } from './matter.js';

/**
 * engine/shadows.js
 *
 * SHARP WHERE IT TOUCHES, SOFT WHERE IT DOES NOT.
 *
 * The sun is not a point, so the edge of a shadow widens with the distance
 * between the thing that throws it and the place it falls. Get that right and a
 * fingertip is standing ON the ground while the crown above it is overhead.
 *
 * To know how wide, a pixel must know how far away its blocker is, and the
 * shadow map as three binds it only answers "lit or not". Rather than give up
 * the free four-tap filtering that comes with that question, the map is read
 * once a frame as plain numbers - a sampler object lets the same texture be
 * bound both ways - and boiled down to a small map of "how high above the
 * ground is whatever shades you here". That map is smooth, so the softness is
 * free of the speckle a per-pixel search would have.
 *
 * It describes the frame before this one, moved by however far the sun's box
 * has slid since. The shadows themselves are never late; only their softness is.
 *
 * Nothing about the shadow map changes. Whoever reads it as a comparison
 * texture (the sunbeams in post.js do) can go on doing so.
 *
 * STUDIO has a shadow map four times as large over a box twice as wide, and gets a
 * small map twice as wide to match: with the old one, one reading in four of the
 * large map would do for all. Such a page may step down to the narrower box in
 * mid-run, so there the width of the box is a number the shader is told and not
 * one that is written into it. Everybody else's shaders are as they were.
 */
const SMALL = 256;
/** Metres to a dot of the small map, whoever's it is. */
const DOT = 48 / SMALL;
/** Tallest blocker the map can tell apart, in metres along the beam. */
const REACH = 32;
/** Metres of blur per metre of distance. The real sun is 0.009; this is a hazier one. */
const SUN_SIZE = 0.021;
const WIDEST = 0.42;

const SOFT = /* glsl */`
#ifdef EMEEM_LIGHT
uniform vec4 uGroundRow;
float softShadow( sampler2DShadow map, vec2 size, vec3 at ) {
	vec4 b = textureLod( tBlock, at.xy + uBlockAt.xy, 0.0 );
	// Nothing within reach of this beam. Most of an open field ends here.
	if ( b.g < 0.012 ) return 1.0;
	float mine = max( dot( uGroundRow, vec4( at, 1.0 ) ), 0.0 );
	float gap = max( b.r * b.r * ${REACH.toFixed(1)} - mine, 0.0 );
	float wide = clamp( gap * uPenumbra.x, 0.0, ${WIDEST.toFixed(2)} ) * uPenumbra.y;
	float radius = max( wide, uPenumbra.z / size.x );
	// A surface tilted to the beam falls away under a wide filter.
	at.z -= wide * uBlockAt.z * step( 0.02, mine );
	float n = wide * size.x < 1.6 ? 5.0 : uMatter.z;
	float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
	float sum = 0.0;
	for ( int i = 0; i < 16; i ++ ) {
		float fi = float( i );
		if ( fi >= n ) break;
		float r = sqrt( ( fi + 0.5 ) / n ), a = fi * 2.399963 + phi;
		sum += texture( map, vec3( at.xy + vec2( cos( a ), sin( a ) ) * r * radius, at.z ) );
	}
	return sum / n;
}
// 1 where the only thing in the sun's way is the body itself: whatever shades
// this point is less than a metre up the beam from it.
float ownShade( vec3 at ) {
	if ( ! SOFT_ON ) return 0.0;
	vec4 b = textureLod( tBlock, at.xy + uBlockAt.xy, 0.0 );
	return 1.0 - smoothstep( 0.6, 1.5, b.r * b.r * ${REACH.toFixed(1)} - max( dot( uGroundRow, vec4( at, 1.0 ) ), 0.0 ) );
}
#endif
`;

{
  const name = 'shadowmap_pars_fragment';
  const s = THREE.ShaderChunk[name];
  const open = 'if ( frustumTest ) {';
  const at = s.indexOf('float getShadow( sampler2DShadow');
  const i = s.indexOf(open, at);
  // The matching bracket: the branch three wrote becomes the way back.
  let j = i + open.length;
  for (let depth = 1; at > 0 && i > 0 && j < s.length; j++) {
    if (s[j] === '{') depth++;
    if (s[j] === '}' && --depth === 0) break;
  }
  if (at > 0 && i > 0 && j < s.length) {
    THREE.ShaderChunk[name] = `${s.slice(0, at)}${SOFT}
${s.slice(at, i + open.length)}
#ifdef EMEEM_LIGHT
if ( SOFT_ON ) shadow = softShadow( shadowMap, shadowMapSize, shadowCoord.xyz ); else
#endif
{${s.slice(i + open.length, j)}}
${s.slice(j)}`;
  } else console.warn('shadows: three draws them differently now');
}

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

/** @param {{studio?:boolean}} [o] */
export function createSoftShadows(renderer, sun, { studio = false } = {}) {
  const SIZE = studio ? SMALL * 2 : SMALL;
  const gl = renderer.getContext();
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  scene.add(quad);
  const target = () => new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: false });
  const A = target();
  const B = target();
  MATTER.tBlock.value = B.texture;

  const read = new THREE.ShaderMaterial({
    name: 'shade-read', depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { tDepth: { value: null }, uRow: { value: new THREE.Vector4() }, uN: { value: 4 } },
    vertexShader: VS,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform highp sampler2D tDepth;
      uniform vec4 uRow;
      uniform int uN;
      void main() {
        ivec2 o = ivec2( gl_FragCoord.xy ) * uN;
        float sum = 0.0, n = 0.0;
        for ( int y = 0; y < 8; y ++ ) { if ( y >= uN ) break;
          for ( int x = 0; x < 8; x ++ ) { if ( x >= uN ) break;
            float d = texelFetch( tDepth, o + ivec2( x, y ), 0 ).r;
            if ( d < 0.9999 ) { sum += max( dot( uRow, vec4( ( vec2( o + ivec2( x, y ) ) + 0.5 ) / float( uN * ${SIZE} ), d, 1.0 ) ), 0.0 ); n += 1.0; }
          } }
        gl_FragColor = vec4( sqrt( min( n > 0.0 ? sum / n : 0.0, ${REACH.toFixed(1)} ) / ${REACH.toFixed(1)} ), n / float( uN * uN ), 0.0, 1.0 );
      }`,
  });
  // Only what could really be shading this spot is averaged: a low thing a
  // metre to the side has no say in it, a crown fifteen metres up has.
  const spread = new THREE.ShaderMaterial({
    name: 'shade-spread', depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { tA: { value: A.texture }, ...(studio ? { uDot: { value: 1 / SIZE } } : {}) },
    vertexShader: VS,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D tA;${studio ? ' uniform float uDot;' : ''}
      void main() {
        const float M = ${DOT.toFixed(5)};
        float sum = 0.0, w = 0.0, any = 0.0;
        for ( int i = 0; i < 25; i ++ ) {
          float r = sqrt( float( i ) / 24.0 ) * 3.4, a = float( i ) * 2.399963;
          vec2 s = texture2D( tA, vUv + vec2( cos( a ), sin( a ) ) * r ${studio ? '* uDot' : `/ ${SIZE.toFixed(1)}`} ).rg;
          float h = s.x * s.x * ${REACH.toFixed(1)};
          float k = s.y * smoothstep( 0.0, 0.35, min( h * ${SUN_SIZE.toFixed(3)}, ${WIDEST.toFixed(2)} ) + M * 1.6 - r * M + 0.2 );
          sum += h * k; w += k;
          if ( r < 2.6 ) any = max( any, s.y );
        }
        gl_FragColor = vec4( sqrt( ( w > 0.0 ? sum / w : 0.0 ) / ${REACH.toFixed(1)} ), max( any, w / 25.0 ), 0.0, 1.0 );
      }`,
  });

  const raw = gl.createSampler();
  gl.samplerParameteri(raw, gl.TEXTURE_COMPARE_MODE, gl.NONE);
  gl.samplerParameteri(raw, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.samplerParameteri(raw, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.samplerParameteri(raw, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.samplerParameteri(raw, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  /** null: not looked at yet. A chip that cannot do this gets the plain filter. */
  let works = null;
  let was = null;                    // the matrix the map in B was made with
  const _was = new THREE.Matrix4();
  const _inv = new THREE.Matrix4();

  /** Height above the ground, measured along the beam, as a function of shadow-map coordinates. */
  function groundRow(m, out) {
    const e = _inv.copy(m).invert().elements;
    const k = 1 / Math.max(0.2, (sun.position.y - sun.target.position.y) / sun.position.distanceTo(sun.target.position) || 0.7);
    return out.set(e[1] * k, e[5] * k, e[9] * k, e[13] * k);
  }

  /** One read-back, behind the loading card: does the map make any sense? */
  function check() {
    const px = new Uint8Array(SIZE * SIZE * 4);
    renderer.readRenderTargetPixels(B, 0, 0, SIZE, SIZE, px);
    let some = 0;
    let none = 0;
    for (let i = 1; i < px.length; i += 4) { if (px[i] > 200) some++; if (px[i] === 0) none++; }
    // Only an answer that varies is an answer. All of one kind: ask again later.
    if (some > 0 && none > 0) works = true;
    else if (++tries > 40) { works = false; console.warn('shadows: no distances from this chip, plain edges instead'); }
  }
  let tries = 0;

  return {
    get works() { return works; },
    target: B,
    /**
     * Run before the frame is drawn, once the sun's box is where it will be.
     * @param {number} tier 0..3
     */
    prepare(tier) {
      const P = MATTER.uPenumbra.value;
      const depth = sun.shadow.map && sun.shadow.map.depthTexture;
      if (tier < 1 || works === false || !depth || !sun.shadow.map) { P.w = 0; was = null; return; }

      // The map on the card is last frame's, and so is the matrix it was made
      // with: three writes the new one while it draws.
      const old = sun.shadow.matrix;
      const keep = renderer.getRenderTarget();
      const auto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      const wide = sun.shadow.camera.right - sun.shadow.camera.left;
      if (studio) spread.uniforms.uDot.value = DOT / wide;
      read.uniforms.tDepth.value = depth;
      read.uniforms.uN.value = Math.max(1, Math.min(8, Math.round(sun.shadow.mapSize.x / SIZE)));
      groundRow(old, read.uniforms.uRow.value);
      quad.material = read;
      try {
        renderer.setRenderTarget(A);
        gl.bindSampler(0, raw);
        renderer.render(scene, cam);
        gl.bindSampler(0, null);
        quad.material = spread;
        renderer.setRenderTarget(B);
        renderer.render(scene, cam);
        if (works === null) check();
      } catch {
        // The picture is drawn after this, and must be drawn whatever happens here.
        works = false;
      } finally {
        gl.bindSampler(0, null);
        renderer.setRenderTarget(keep);
        renderer.shadowMap.autoUpdate = auto;
      }

      // Where this frame's box will be, worked out the way three is about to.
      _was.copy(old);
      was = _was;
      sun.updateMatrixWorld();
      sun.shadow.updateMatrices(sun);
      const now = sun.shadow.matrix.elements;
      const e = was.elements;
      MATTER.uBlockAt.value.set(e[12] - now[12], e[13] - now[13], wide * 0.55 / (sun.shadow.camera.far - sun.shadow.camera.near));
      groundRow(sun.shadow.matrix, MATTER.uGroundRow.value);
      // A new run starts somewhere else altogether, and what the map knows about
      // the old place is no use there: it would say that nothing shades you. One
      // frame with plain edges is not noticed. One without shadows is.
      const here = Math.abs(e[12] - now[12]) + Math.abs(e[13] - now[13]) < 0.3;
      P.set(SUN_SIZE, 1 / wide, tier > 2 ? 1.5 : 1.05, works && here ? 1 : 0);
    },
  };
}
