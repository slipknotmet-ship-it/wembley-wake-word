import * as THREE from 'three';
import { load } from '../engine/assets.js';
import { MATTER } from '../engine/matter.js';

/**
 * entities/fallsMaps.js - what white water looks like close to, as three pictures.
 *
 * One small grey file holds all of it (tools/bake-falls.py makes it, out of nothing
 * but arithmetic): water coming down, the net foam draws on a pool, the heaps it
 * boils up in, and eight bursts of spray. It is fetched once the first run is on its
 * way, so that nobody waits for it, and taken apart here on the graphics chip into
 * what the shaders want to read: how much there is, how it is shaded in its folds,
 * and which way each bit of it faces.
 *
 * Until it has come, or if it never does, the same three are made from the noise the
 * game already has. That is plainer water, and it is still water.
 */
/** Light down here: what of it is shared by everything wet. `p` is in the set's own space. */
export const WET_LIGHT = /* glsl */`
uniform vec3 uSunC; uniform vec3 uShadeC; uniform vec3 uSunD; uniform float uLight; uniform float uT;
// The wall on the sun's side keeps it off everything under a slanting line.
float sunAt( vec3 p ) {
	float edge = p.y + ( p.x + 20.0 ) * ${(0.68 / 0.56).toFixed(4)} - 2.0;
	return smoothstep( -4.5, 4.5, edge + sin( p.x * 1.7 + p.z ) * 1.1 + sin( p.y * 0.9 ) * 0.9 );
}
// White water. Light goes in, wanders about among the bubbles and comes out somewhere near:
// so it is never dark on the far side, only bluer, and its folds are where it is darkest.
vec3 whiteAt( vec3 p, vec3 n, float open, float thick ) {
	float s = dot( n, uSunD ), up = n.y * 0.5 + 0.5;
	vec3 c = uShadeC * ( 0.76 + 0.24 * up ) * mix( vec3( 0.60, 0.67, 0.69 ), vec3( 1.0 ), open );
	float sun = sunAt( p );
	c += uSunC * sun * ( smoothstep( -0.35, 1.05, s ) * ( 0.10 + 0.90 * open * open ) + 0.10 * ( 1.0 - thick ) ) * 0.46;
	return c;
}`;

const QUAD = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy * 2.0, 0.0, 1.0 ); }`;

/** The same page as the file, drawn rather than fetched: a quarter of it at a time is enough. */
const STANDIN = /* glsl */`
varying vec2 vUv; uniform sampler2D tN;
vec4 N( vec2 p ) { return textureLod( tN, p, 0.0 ); }
float ridge( float n, float w ) { return 1.0 - smoothstep( 0.0, w, abs( n - 0.5 ) * 2.0 ); }
void main() {
	float o;
	if ( vUv.x < 0.5 ) {
		vec2 p = vec2( vUv.x * 2.0, vUv.y );
		float w = N( p * vec2( 2.0, 1.0 ) ).b;
		float a = N( vec2( p.x * 3.0, p.y + w * 0.12 ) ).a, b = N( vec2( p.x * 9.0 + 0.3, p.y * 2.0 ) ).a, c = N( vec2( p.x * 19.0, p.y * 3.0 + 0.5 ) ).a;
		o = smoothstep( 0.22, 1.0, a * 0.44 + b * 0.34 + c * 0.28 );
	} else if ( vUv.y > 0.5 ) {
		vec2 p = vec2( fract( vUv.x * 4.0 ), vUv.y * 2.0 - 1.0 );
		vec2 w = ( N( p * 2.0 ).ba - 0.5 ) * 0.22;
		if ( vUv.x < 0.75 ) o = max( ridge( N( p * 2.0 + w ).a, 0.34 ), 0.75 * ridge( N( p * 5.0 - w ).a, 0.40 ) );
		else o = ( 1.0 - ridge( N( p * 2.0 + w ).a, 0.9 ) ) * 0.5 + ( 1.0 - ridge( N( p * 5.0 + w ).a, 0.9 ) ) * 0.3 + N( p * 9.0 ).a * 0.2;
	} else {
		vec2 c = vec2( fract( vUv.x * 8.0 ) - 0.5, 1.0 - fract( vUv.y * 4.0 ) ); float k = floor( vUv.x * 8.0 ) + 4.0 * floor( vUv.y * 4.0 );
		float r = length( c + vec2( 0.0, 0.08 ) ), t = atan( c.x, c.y + 0.08 );
		float f = N( vec2( t * 0.9 + k * 0.17, r * 0.35 - k * 0.11 ) ).a * 0.6 + N( vec2( t * 2.6 + k * 0.31, r * 0.8 ) ).a * 0.4;
		o = smoothstep( 0.30, 0.75, f + 0.45 - r * 1.1 ) * ( 1.0 - smoothstep( 0.5, 0.95, r + abs( t ) * 0.28 ) ) * smoothstep( 0.0, 0.08, c.y );
	}
	gl_FragColor = vec4( o, o, o, 1.0 );
}`;

const SPLIT = /* glsl */`
varying vec2 vUv; uniform sampler2D tS; uniform int uPart; uniform vec2 uPx;
// Reading one part of the page must not run over into the next: each comes round on itself.
float at( vec2 p, vec4 box ) { return textureLod( tS, box.xy + ( fract( p ) * ( 1.0 - 2.0 * uPx / box.zw ) + uPx / box.zw ) * box.zw, 0.0 ).r; }
const vec4 FALL = vec4( 0.0, 0.0, 0.5, 1.0 ), LACE = vec4( 0.5, 0.5, 0.25, 0.5 ), HEAP = vec4( 0.75, 0.5, 0.25, 0.5 );
// Eight bursts on one page. What is asked for beyond the edge of this one is air, and not the one next to it: where
// the softened one had some of its neighbour in it, the edge of the card stood in the air beside the fall.
float spray( vec2 p ) {
	vec2 i = floor( vUv * vec2( 4.0, 2.0 ) ), f = p * vec2( 4.0, 2.0 ) - i, q = clamp( f, 0.004, 0.996 ), d = smoothstep( 0.0, 0.03, min( f, 1.0 - f ) );
	return textureLod( tS, vec2( 0.5 + ( i.x + q.x ) * 0.125, 0.5 - ( i.y + q.y ) * 0.25 ), 0.0 ).r * d.x * d.y;
}
float soft( vec2 p, vec2 r, int what ) {
	float s = 0.0, w = 0.0;
	for ( int j = - 3; j <= 3; j ++ ) for ( int i = - 3; i <= 3; i ++ ) {
		vec2 o = vec2( float( i ), float( j ) ) / 3.0; float k = exp( - dot( o, o ) * 1.6 );
		s += k * ( what == 0 ? at( p + o * r, FALL ) : what == 1 ? at( p + o * r, HEAP ) : spray( p + o * r ) ); w += k;
	}
	return s / w;
}
void main() {
	vec2 e;
	if ( uPart == 0 ) {
		float c = at( vUv, FALL ), b = soft( vUv, vec2( 0.016, 0.030 ), 0 );
		e = vec2( 2.2 ) / 1024.0;
		// Rounded as the ropes are, not as rough as the drops on them: the slope comes off a softened height.
		float h0 = soft( vUv - vec2( e.x * 2.0, 0.0 ), vec2( 0.005, 0.010 ), 0 ), h1 = soft( vUv + vec2( e.x * 2.0, 0.0 ), vec2( 0.005, 0.010 ), 0 );
		float h2 = soft( vUv - vec2( 0.0, e.y * 3.0 ), vec2( 0.005, 0.010 ), 0 ), h3 = soft( vUv + vec2( 0.0, e.y * 3.0 ), vec2( 0.005, 0.010 ), 0 );
		gl_FragColor = vec4( c, clamp( vec2( h0 - h1, h2 - h3 ) * vec2( 1.5, 1.2 ) + 0.5, 0.0, 1.0 ), b );
	} else if ( uPart == 1 ) {
		float h = at( vUv, HEAP ); e = vec2( 1.5 / 512.0, 0.0 );
		vec2 g = vec2( at( vUv - e.xy, HEAP ) - at( vUv + e.xy, HEAP ), at( vUv - e.yx, HEAP ) - at( vUv + e.yx, HEAP ) );
		gl_FragColor = vec4( h, at( vUv, LACE ), clamp( g * 4.0 + 0.5, 0.0, 1.0 ) );
	} else {
		float c = spray( vUv ); e = vec2( 0.006, 0.0 );
		vec2 r = vec2( 0.012, 0.024 );
		float h0 = soft( vUv - e.xy, r, 2 ), h1 = soft( vUv + e.xy, r, 2 ), h2 = soft( vUv - e.yx * 2.0, r, 2 ), h3 = soft( vUv + e.yx * 2.0, r, 2 );
		gl_FragColor = vec4( c, clamp( vec2( h0 - h1, h2 - h3 ) * 1.6 + 0.5, 0.0, 1.0 ), ( h0 + h1 + h2 + h3 ) * 0.25 );
	}
}`;

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {{lean:boolean}} o
 */
export function createFallsMaps(renderer, { lean }) {
  const make = (w, h) => {
    const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    t.texture.anisotropy = lean ? 1 : 4;
    return t;
  };
  const k = lean ? 1 : 2;
  /** fall: how much, which way it faces, how much hereabouts. foam: height of the heaps, the net, which way. spray: how much, which way, hereabouts. */
  const out = { fall: make(512 * k, 512 * k), foam: make(256 * k, 256 * k), spray: make(512 * k, 256 * k) };
  const scene = new THREE.Scene(), cam = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
  quad.frustumCulled = false;
  scene.add(quad);
  const mat = (name, fragmentShader, uniforms) => new THREE.ShaderMaterial({ name, vertexShader: QUAD, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const stand = mat('falls-standin', STANDIN, { tN: MATTER.tNoise });
  const split = mat('falls-split', SPLIT, { tS: { value: null }, uPart: { value: 0 }, uPx: { value: new THREE.Vector2() } });
  let page = null, real = false, asked = false;

  function draw(material, target) {
    const was = renderer.getRenderTarget(), auto = renderer.autoClear, tone = renderer.toneMapping;
    quad.material = material;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
    renderer.setRenderTarget(was);
    renderer.autoClear = auto; renderer.toneMapping = tone;
  }
  /** In `strips`, because every point of it looks at two hundred others: all at once it would be a dropped frame. */
  function* take(texture, w, h, strips) {
    split.uniforms.tS.value = texture;
    split.uniforms.uPx.value.set(0.5 / w, 0.5 / h);
    for (const [i, name] of ['fall', 'foam', 'spray'].entries()) {
      const t = out[name], n = i === 1 ? 1 : strips;
      split.uniforms.uPart.value = i;
      t.scissorTest = n > 1;
      for (let k = 0; k < n; k++) { t.scissor.set(0, (k * t.height) / n, t.width, t.height / n); draw(split, t); yield; }
      t.scissorTest = false;
    }
  }

  return {
    tex: { fall: out.fall.texture, foam: out.foam.texture, spray: out.spray.texture },
    /** What there is at once, made of what there is already. Behind the loading card. */
    first() {
      page = new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: false });
      draw(stand, page);
      const g = take(page.texture, 1024, 512, 1);
      while (!g.next().done);
      page.dispose();
    },
    /** Sends for the real ones. The promise is for what remains to be done on this thread, a piece at a time. */
    async fetch() {
      if (asked) return null;
      asked = true;
      const blob = await load('falls.webp', 'blob');
      // Unpacked off this thread: two million points would be a dropped frame.
      const image = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      return (function* () {
        const t = new THREE.Texture(image);
        t.flipY = false;
        t.format = THREE.RedFormat;
        t.generateMipmaps = false;
        t.minFilter = THREE.LinearFilter;
        t.needsUpdate = true;
        renderer.initTexture(t);
        yield;
        yield* take(t, image.width, image.height, 8);
        real = true;
        t.dispose();
        if (image.close) image.close();
      })();
    },
    real: () => real,
  };
}
