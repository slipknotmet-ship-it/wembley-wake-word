import * as THREE from 'three';
import { createUpscaler, SKY_Z } from './upscale.js';
import { createGrade, GRADE_PARS } from './grade.js';
import { BUILD, MATTER } from './matter.js';

/**
 * engine/post.js - what a lens and the air do to a picture.
 *
 * Six things separate a lit scene from a photograph of one:
 *
 *   contact   light fails to reach into corners. Measured from the depth buffer,
 *             everywhere at once, so grass has depth and feet touch the ground.
 *   air       in a misty wood you see the sunbeams themselves. Each pixel walks
 *             toward its surface asking the shadow map "is it lit HERE?", through
 *             mist that hangs in banks and drifts.
 *   detail    drawn small and put back together sharp. See upscale.js.
 *   glare     bright things bleed, because no lens is perfect.
 *   grade     the film each place was shot on. See grade.js.
 *   film      a darker rim, a little grain.
 *
 * The order of a frame, and the size each step is drawn at:
 *
 *   scene (small) -> contact and air (half of small) -> put together (small)
 *         -> upscale (full) -> glare (a quarter of full, and down) -> finish (full)
 *
 * Contact and air go in BEFORE the upscale on purpose. They are measured with a
 * handful of samples in a different pattern every frame, and the upscaler's
 * memory averages those frames, so a phone gets the look of forty steps for the
 * price of eight.
 *
 * EVERYTHING HERE WORKS ON THE FINISHED PICTURE. The sky and the fog live in
 * display space (see atmosphere.js), so the scene is tone mapped as it is drawn
 * and this file receives the same colours the screen would have. three only
 * does that for a render target it believes belongs to a headset, which is what
 * the isXRRenderTarget flag on the scene target is about.
 */

const VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

/** Interleaved gradient noise: the cheapest dither that blurs away cleanly. */
const DITHER = /* glsl */`float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }`;

/** Screen colour to light and back. A square and a root: near enough, exact there and back, and a tenth of the price. */
const SPACES = /* glsl */`
vec3 lin( vec3 c ) { return c * c; }
vec3 dis( vec3 c ) { return sqrt( max( c, 0.0 ) ); }`;

const GLOWS = 5;
/** Metres the air is walked. Past this the fog in atmosphere.js has taken over. */
const REACH = 46;
/**
 * At studio the sun's shadows reach almost twice as far, so the air is walked as
 * far as they go and there are beams between the trunks at the back as well. And
 * the contact shade, which everybody else has at half size along with the air, is
 * a picture of its own at full size there: dark under every leaf and not a soft
 * patch under every fern. Both can be turned down to what ultra has without
 * building a shader, because a page that began at studio may have to step down.
 */
const REACH_STUDIO = 84;

/**
 * A block of smoke: three sizes of soft noise that repeats without a seam.
 * Made here rather than downloaded, and small enough that reading it costs a
 * phone about what reading a pixel of a photograph does.
 */
function smoke() {
  const N = 32;
  const data = new Uint8Array(N * N * N);
  const sum = new Float32Array(N * N * N);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let amp = 1;
  for (const cells of [4, 8, 16]) {
    const g = new Float32Array(cells * cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    const at = (x, y, z) => g[(x % cells) + cells * ((y % cells) + cells * (z % cells))];
    const k = cells / N;
    for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
      const X = x * k, Y = y * k, Z = z * k;
      const i = X | 0, j = Y | 0, l = Z | 0;
      let a = X - i, b = Y - j, c = Z - l;
      a *= a * (3 - 2 * a); b *= b * (3 - 2 * b); c *= c * (3 - 2 * c);
      const p = (at(i, j, l) * (1 - a) + at(i + 1, j, l) * a) * (1 - b) + (at(i, j + 1, l) * (1 - a) + at(i + 1, j + 1, l) * a) * b;
      const q = (at(i, j, l + 1) * (1 - a) + at(i + 1, j, l + 1) * a) * (1 - b) + (at(i, j + 1, l + 1) * (1 - a) + at(i + 1, j + 1, l + 1) * a) * b;
      sum[o] += (p * (1 - c) + q * c) * amp;
    }
    amp *= 0.5;
  }
  let lo = 1e9, hi = -1e9;
  for (const v of sum) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < sum.length; i++) data[i] = Math.round(((sum[i] - lo) / (hi - lo)) * 255);
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.PerspectiveCamera} camera
 * @param {THREE.DirectionalLight} sun
 * @param {{up:boolean, lens:boolean, studio?:boolean}} want  the upscaler, the lens effects, and more of both
 */
export function createPost(renderer, camera, sun, want) {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  scene.add(quad);
  function pass(m, target) {
    quad.material = m;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
  }
  const mat = (name, uniforms, fragmentShader, defines = {}) => new THREE.ShaderMaterial({
    name, defines, uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const half = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });

  // Ten bits a colour, in the four bytes eight would take: enough that lifting
  // the shadows of a night does not show the steps. Without the upscaler the
  // edges have to be smoothed as they are drawn, so then it is multisampled.
  const main = new THREE.WebGLRenderTarget(1, 1, { type: 'UNSIGNED_INT_2_10_10_10_REV', internalFormat: 'RGB10_A2', samples: want.up ? 0 : 4, colorSpace: THREE.SRGBColorSpace });
  main.isXRRenderTarget = true;
  main.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  /** The scene with its contact shade and its air, and view distance in alpha. This frame's and the last. */
  const whole = [half(), half()];
  let turn = 0;
  const airA = half();
  const airB = half();
  const fine = want.studio ? [half(), half()] : null;
  const down = Array.from({ length: GLOWS }, half);
  const up = Array.from({ length: GLOWS - 1 }, half);

  const common = {
    tDepth: { value: main.depthTexture },
    uProj: { value: new THREE.Vector4() },          // to unproject: 1/P00, 1/P11, near, far
    uTexel: { value: new THREE.Vector2() },
    uFrame: { value: 0 },
    uUp: { value: new THREE.Vector4(0, 1, 0, 0) },  // from a place in front of the lens to its height in the world
  };
  const film = createGrade();
  const upscaler = want.up ? createUpscaler({ renderer, mat, pass, half, common, main }, camera) : null;

  /** What is switched on. The suites and the comparison pictures turn these off one by one. */
  const on = { ao: true, rays: true, air: true, glow: true, grade: true, film: true, sharpen: true, stretch: false, sharp: 0.5 };

  const DEPTH = /* glsl */`
    uniform highp sampler2D tDepth; uniform vec4 uProj; uniform vec2 uTexel;
    float linZ( float d ) { return uProj.z * uProj.w / ( uProj.w - d * ( uProj.w - uProj.z ) ); }
    vec3 viewAt( vec2 uv ) { float z = linZ( textureLod( tDepth, uv, 0.0 ).r ); return vec3( ( uv * 2.0 - 1.0 ) * uProj.xy * z, - z ); }`;

  /* ------------------------------------------------ contact shade and air */
  /** three's shadow map answers "is it lit" itself, unless it is told to keep raw depths. */
  const answers = () => {
    const map = sun.shadow.map;
    if (map && map.depthTexture) return !!map.depthTexture.compareFunction;
    return renderer.shadowMap.type === THREE.PCFShadowMap || renderer.shadowMap.type === THREE.PCFSoftShadowMap;
  };
  // Two programs, not one with a switch in it: a shadow sampler with nothing
  // bound makes the whole draw fail, and a failed draw here is a black world.
  // Studio has a third, for the contact shade it draws by itself: see RAYS in studio/shaders.js.
  const makeAir = (beams, rays = 0) => mat(`post-air-${rays ? 'rays' : beams}`, {
    ...common,
    uTaps: { value: 8 }, uSteps: { value: 8 },
    uInvView: { value: new THREE.Matrix4() },
    uShadowM: { value: new THREE.Matrix4() },
    uMist: { value: new THREE.Vector4() },          // density, how fast it thins with height, banks, canopy
    uTime: { value: 0 }, ...(fine ? { uWalk: { value: REACH }, uLeaf: { value: new THREE.Vector2(0.47, 0.58) } } : {}),
    uAcross: { value: new THREE.Vector3(1, 0, 0) }, uAlong: { value: new THREE.Vector3(0, 0, 1) },
    ...(beams ? { tShadow: { value: null }, tSmoke: { value: null } } : {}),
    ...(rays ? { tShadow: { value: null }, uSunV: { value: new THREE.Vector3(0, 0, -1) }, tNoise: MATTER.tNoise, uMatter: MATTER.uMatter, uCloud: MATTER.uCloud, uSlant: MATTER.uSlant, uWind: MATTER.uWind } : {}),
  }, /* glsl */`
    varying vec2 vUv;
    ${DEPTH}
    ${DITHER}
    uniform float uFrame; uniform int uTaps; uniform int uSteps; uniform vec4 uUp;
    #if BEAMS
    uniform mat4 uInvView; uniform mat4 uShadowM; uniform vec4 uMist; uniform float uTime; uniform vec3 uAcross; uniform vec3 uAlong;${fine ? ' uniform float uWalk; uniform vec2 uLeaf;' : ''}
    uniform highp sampler3D tSmoke;
    #if ANSWERS
    uniform highp sampler2DShadow tShadow;
    float open( vec3 s ) { return texture( tShadow, s ); }
    #else
    uniform highp sampler2D tShadow;
    float open( vec3 s ) { return step( s.z, textureLod( tShadow, s.xy, 0.0 ).r ); }
    #endif
    #endif${rays ? BUILD.text.RAYS : ''}

    void main() {
      float raw = textureLod( tDepth, vUv, 0.0 ).r;
      float z = linZ( raw );
      vec3 p = vec3( ( vUv * 2.0 - 1.0 ) * uProj.xy * z, - z );
      // A different pattern every frame, and one that fills in evenly over them.
      float dither = ign( gl_FragCoord.xy + 5.588238 * uFrame );
      float ao = 1.0;
      if ( uTaps > 0 && raw < 0.99999 && - p.z < 90.0 ) {
        // The surface's facing, from whichever neighbours are really on it.
        vec3 r = viewAt( vUv + vec2( uTexel.x, 0.0 ) ), l = viewAt( vUv - vec2( uTexel.x, 0.0 ) );
        vec3 t = viewAt( vUv + vec2( 0.0, uTexel.y ) ), b = viewAt( vUv - vec2( 0.0, uTexel.y ) );
        vec3 dx = abs( r.z - p.z ) < abs( p.z - l.z ) ? r - p : p - l;
        vec3 dy = abs( t.z - p.z ) < abs( p.z - b.z ) ? t - p : p - b;
        // Leaning upward: grass is flat cards facing the lens, and going by those
        // every tuft would be black all over. Light comes from above, so what
        // counts is what is over a blade: dark at the root, bright at the tip.
        vec3 flat1 = normalize( cross( dx, dy ) );
        vec3 n = normalize( flat1 + uUp.xyz * 0.9 );
        float occ = 0.0, taps = float( uTaps );
        // Each tap a golden angle on from the last, turned rather than worked out.
        vec2 aim = vec2( cos( dither * 8.68318 ), sin( dither * 8.68318 ) );
        const mat2 golden = mat2( - 0.737369, 0.675490, - 0.675490, - 0.737369 );
        vec2 lens = 0.5 / ( uProj.xy * - p.z );
        // A tight ring for creases and a wide one for "under the log".
        for ( int i = 0; i < 16; i ++ ) {
          if ( i >= uTaps ) break;
          float f = ( float( i ) + dither ) / taps;
          float rad = mix( ${fine ? '0.05' : '0.10'}, 2.1, f * sqrt( f ) );
          vec2 o = aim * rad * lens;
          aim = golden * aim;
          vec3 s = viewAt( vUv + clamp( o, -0.25, 0.25 ) ) - p;
          float d = length( s );
          // And never by its own surface: leaning up, a bare wall would find the
          // rest of itself overhead and go grey from top to bottom.
          float c = max( 0.0, dot( s, n ) / ( d + 1e-4 ) - 0.10 ) * smoothstep( 0.04, 0.22, dot( s, flat1 ) / ( d + 1e-4 ) );
          occ += c * ( 1.0 - smoothstep( rad * 0.9, rad * 2.2 + 0.15, d ) );
        }
        ao = clamp( 1.0 - occ / taps * 5.8, 0.2, 1.0 );
        ao = mix( ao, 1.0, smoothstep( 45.0, 90.0, - p.z ) );
      }
      float lit = 0.0, thru = 1.0;${rays ? '\n      lit = sunRay( p, raw, dither );' : ''}
      #if BEAMS
      {
        vec3 a = uInvView[ 3 ].xyz;
        vec3 w = ( uInvView * vec4( p, 1.0 ) ).xyz - a;
        float full = length( w );
        float len = min( full, ${fine ? 'uWalk' : REACH.toFixed(1)} );
        w /= full;
        float N = float( uSteps ), size = len / N;
        for ( int i = 0; i < 32; i ++ ) {
          if ( i >= uSteps ) break;
          vec3 q = a + w * size * ( float( i ) + dither );
          // Mist lies low, thins as it rises, and gathers into banks that drift.
          float bank = textureLod( tSmoke, q * vec3( 0.031, 0.062, 0.031 ) + vec3( uTime * 0.012, uTime * -0.004, uTime * 0.007 ), 0.0 ).r;
          float dens = uMist.x * exp( - max( q.y, 0.0 ) * uMist.y ) * mix( 1.0, 2.6 * smoothstep( 0.28, 0.80, bank ), uMist.z );
          // Never between the lens and the hand, or the sweets you are reaching for:
          // it is something you run toward, not something you look through.
          dens *= smoothstep( 5.0, 17.0, size * ( float( i ) + dither ) );
          vec4 s = uShadowM * vec4( q, 1.0 );
          s.xyz /= s.w;
          float v = 1.0;
          vec2 e = abs( s.xy - 0.5 );
          float in1 = 1.0 - smoothstep( 0.40, 0.495, max( e.x, e.y ) );
          if ( in1 > 0.0 && s.z < 1.0 ) v = open( vec3( s.xy, s.z - 0.0012 ) );
          // Trees higher and farther than the shadow map holds. Looked up along
          // the sun's own direction, so every gap in the leaves is a shaft.
          v = mix( 1.0, v, in1 );
          if ( uMist.w > 0.0 && v > 0.0 ) {
            float leaf = textureLod( tSmoke, vec3( vec2( dot( q, uAcross ), dot( q, uAlong ) ) * 0.052, 0.37 + uTime * ${fine ? '0.001' : '0.004'} ), 0.0 ).r;
            v *= mix( 1.0, smoothstep( ${fine ? 'uLeaf.x, uLeaf.y' : '0.47, 0.58'}, leaf ), uMist.w );
          }
          float x = dens * size, t = 1.0 / ( 1.0 + x + 0.5 * x * x );
          lit += thru * ( 1.0 - t ) * v;
          thru *= t;
        }
      }
      #endif
      gl_FragColor = vec4( ao, lit, thru, min( - p.z, ${SKY_Z.toFixed(1)} ) );
    }`, { BEAMS: beams, ANSWERS: answers() ? 1 : 0 });
  const airPlain = makeAir(0);
  const airBeams = makeAir(1);
  const airRays = fine && BUILD.text ? makeAir(0, 1) : null;

  const blur = mat('post-blur', { tA: { value: null }, uDir: { value: new THREE.Vector2() }, uWide: { value: 4 } }, /* glsl */`
    varying vec2 vUv; uniform sampler2D tA; uniform vec2 uDir; uniform int uWide;
    void main() {
      vec4 c = textureLod( tA, vUv, 0.0 );
      vec3 s = c.rgb; float w = 1.0;
      for ( int i = 1; i <= 4; i ++ ) {
        if ( i > uWide ) break;
        for ( int j = - 1; j <= 1; j += 2 ) {
          vec4 q = textureLod( tA, vUv + uDir * float( i * j ), 0.0 );
          // Never blur across an edge: the far side is a different object.
          float k = exp( - float( i * i ) * 0.09 ) * max( 0.0, 1.0 - abs( q.a - c.a ) / ( 0.06 * c.a + 0.05 ) );
          s += q.rgb * k; w += k;
        }
      }
      gl_FragColor = vec4( s / w, c.a );
    }`);

  /* ---------------------------------------------------------- put together */
  const join = mat('post-join', {
    ...common,
    tA: { value: main.texture }, tAir: { value: airA.texture },
    uAO: { value: 0 }, uSunC: { value: new THREE.Vector3() }, uHaze: { value: new THREE.Vector3() }, uSunV: { value: new THREE.Vector3(0, 0, -1) },
    uFog: { value: new THREE.Vector2(20, 100) },
    uAir: { value: 0 }, uFoam: { value: 0 },
    ...(fine ? { tShade: { value: fine[0].texture }, uFine: { value: 0 }, uSunless: { value: new THREE.Vector3(0.4, 0.4, 0.4) } } : {}),
  }, /* glsl */`
    varying vec2 vUv;
    ${DEPTH}
    ${SPACES}
    uniform sampler2D tA; uniform sampler2D tAir;${fine ? ' uniform sampler2D tShade; uniform float uFine; uniform vec3 uSunless;' : ''}
    uniform float uAO; uniform float uAir; uniform vec3 uSunC; uniform vec3 uHaze; uniform vec3 uSunV; uniform vec2 uFog; uniform float uFoam;
    void main() {
      float raw = textureLod( tDepth, vUv, 0.0 ).r;
      float z = linZ( raw );
      vec4 a = textureLod( tA, vUv, 0.0 );
      vec3 c = clamp( a.rgb, 0.0, 1.0 );
      if ( uAO + uAir > 0.0 ) {
        // The contact pass is half size: take the samples that are on this surface.
        vec4 q = vec4( 0.0 ); float w = 0.0;
        for ( int i = 0; i < 4; i ++ ) {
          vec4 s = textureLod( tAir, vUv + uTexel * 1.5 * vec2( i < 2 ? - 0.5 : 0.5, ( i & 1 ) == 0 ? - 0.5 : 0.5 ), 0.0 );
          float k = 1.0 / ( 0.02 + abs( s.a - z ) / z );
          q += s * k; w += k;
        }
        q /= w;${fine ? '\n        vec3 own = textureLod( tShade, vUv, 0.0 ).rgb;\n        if ( uFine > 0.5 ) q.r = own.r;' : ''}
        vec3 l = lin( c );${fine ? '\n        if ( uFine > 0.5 ) l *= mix( vec3( 1.0 ), uSunless, own.g * ( 1.0 - smoothstep( uFog.x, uFog.y, z ) ) );' : ''}
        float solid = raw < 0.99999 ? 1.0 - smoothstep( uFog.x, uFog.y, z ) : 0.0;
        // Light that gets into a corner has come off its sides, and brings their
        // colour. Plain grey there put a bruise in the crook of his arm.
        // Spray is in no depth picture. What shade there is belongs to the stone behind it, and drawn onto the
        // white of the falls it hung there in dark bars. All of that water leaves its mark in alpha (upscale.js).
        float x = mix( 1.0, pow( q.r, 1.15 ), uAO * solid * mix( 1.0, smoothstep( 0.30, 1.0, a.a ), uFoam ) );
        l *= max( vec3( x ), ( ( x * ( 2.0404 * l - 0.3324 ) - 4.7951 * l + 0.6417 ) * x + 2.7552 * l + 0.6903 ) * x );
        if ( uAir > 0.0 ) {
          // Mist throws light onward far more than sideways, so it is brightest in
          // the part of the picture that faces the sun.
          float toward = clamp( dot( normalize( vec3( ( vUv * 2.0 - 1.0 ) * uProj.xy, - 1.0 ) ), uSunV ) * 0.5 + 0.5, 0.0, 1.0 );
          l = l * q.b + uHaze * ( 1.0 - q.b ) + uSunC * q.g * ( 0.6 + 1.35 * toward * toward * toward );
        }
        c = dis( l );
      }
      gl_FragColor = vec4( c, raw < 0.99999 ? z : ${SKY_Z.toFixed(1)} );
    }`);

  /* ------------------------------------------------------------- the glare */
  const first = mat('post-bright', { tA: { value: null }, uT: { value: new THREE.Vector2() } }, /* glsl */`
    varying vec2 vUv; uniform sampler2D tA; uniform vec2 uT;
    void main() {
      vec3 c = textureLod( tA, vUv + uT * vec2( 1, 1 ), 0.0 ).rgb + textureLod( tA, vUv + uT * vec2( - 1, 1 ), 0.0 ).rgb
        + textureLod( tA, vUv + uT * vec2( 1, - 1 ), 0.0 ).rgb + textureLod( tA, vUv + uT * vec2( - 1, - 1 ), 0.0 ).rgb;
      c = min( c * 0.25, vec3( 1.0 ) );
      c = c * c * ( c * 0.305 + 0.695 );                        // near enough to linear
      float l = max( c.r, max( c.g, c.b ) );
      gl_FragColor = vec4( c * smoothstep( 0.55, 1.05, l ), 1.0 );
    }`);
  const downM = mat('post-down', { tA: { value: null }, uT: { value: new THREE.Vector2() } }, /* glsl */`
    varying vec2 vUv; uniform sampler2D tA; uniform vec2 uT;
    void main() {
      vec3 s = texture2D( tA, vUv ).rgb * 4.0;
      s += texture2D( tA, vUv + uT * vec2( 1, 1 ) ).rgb + texture2D( tA, vUv + uT * vec2( - 1, 1 ) ).rgb + texture2D( tA, vUv + uT * vec2( 1, - 1 ) ).rgb + texture2D( tA, vUv + uT * vec2( - 1, - 1 ) ).rgb;
      gl_FragColor = vec4( s / 8.0, 1.0 );
    }`);
  const upM = mat('post-up', { tA: { value: null }, tB: { value: null }, uT: { value: new THREE.Vector2() } }, /* glsl */`
    varying vec2 vUv; uniform sampler2D tA; uniform sampler2D tB; uniform vec2 uT;
    void main() {
      vec3 s = texture2D( tA, vUv + uT * vec2( 1, 1 ) ).rgb + texture2D( tA, vUv + uT * vec2( - 1, 1 ) ).rgb + texture2D( tA, vUv + uT * vec2( 1, - 1 ) ).rgb + texture2D( tA, vUv + uT * vec2( - 1, - 1 ) ).rgb;
      s = s * 2.0 + texture2D( tA, vUv + uT * vec2( 2, 0 ) ).rgb + texture2D( tA, vUv - uT * vec2( 2, 0 ) ).rgb + texture2D( tA, vUv + uT * vec2( 0, 2 ) ).rgb + texture2D( tA, vUv - uT * vec2( 0, 2 ) ).rgb;
      gl_FragColor = vec4( texture2D( tB, vUv ).rgb + s / 12.0 * 0.86, 1.0 );
    }`);

  /* ------------------------------------------------------------ the finish */
  const finish = mat('post-finish', {
    uProj: common.uProj, uUp: common.uUp, uFloor: { value: new THREE.Vector2() },
    tA: { value: null }, tGlow: { value: null }, tZ: { value: null },
    uOut: { value: new THREE.Vector2() },
    uGlow: { value: 0.16 }, uSharp: { value: 0.5 }, uFilm: { value: 1 },
    uTime: { value: 0 }, uAspect: { value: 1 },
    uFocus: { value: new THREE.Vector2(6, 0) },     // distance in focus, and how strongly the rest is not
    uKeep: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] },
    ...film.uniforms,
  }, /* glsl */`
    varying vec2 vUv;
    uniform vec4 uProj; uniform vec4 uUp; uniform vec2 uFloor;
    ${DITHER}
    ${SPACES}
    ${GRADE_PARS}
    uniform sampler2D tA; uniform sampler2D tGlow; uniform sampler2D tZ; uniform vec2 uOut;
    uniform float uGlow; uniform float uSharp; uniform float uFilm; uniform float uTime; uniform float uAspect; uniform vec2 uFocus; uniform vec4 uKeep[ 2 ];
    float coc( float z ) { return clamp( abs( z - uFocus.x ) / ( z + 0.5 ) - 0.10, 0.0, 1.0 ) * uFocus.y; }
    void main() {
      vec3 c = textureLod( tA, vUv, 0.0 ).rgb;
      // Sharpen by as much as the four neighbours allow and no more: never past
      // the brightest or darkest of them, so an edge gets crisp and grows no halo.
      vec3 r = textureLod( tA, vUv + vec2( uOut.x, 0.0 ), 0.0 ).rgb, l = textureLod( tA, vUv - vec2( uOut.x, 0.0 ), 0.0 ).rgb;
      vec3 t = textureLod( tA, vUv + vec2( 0.0, uOut.y ), 0.0 ).rgb, b = textureLod( tA, vUv - vec2( 0.0, uOut.y ), 0.0 ).rgb;
      vec3 lo = min( min( r, l ), min( t, b ) ), hi = max( max( r, l ), max( t, b ) );
      vec3 room = max( - lo / max( 4.0 * hi, 1e-3 ), ( 1.0 - hi ) / min( 4.0 * lo - 4.0, - 1e-3 ) );
      float k = clamp( max( room.r, max( room.g, room.b ) ), - 0.1875, 0.0 ) * uSharp;
      c = clamp( ( c + k * ( r + l + t + b ) ) / ( 1.0 + 4.0 * k ), 0.0, 1.0 );
      if ( uFocus.y > 0.001 ) {
        float rr = coc( textureLod( tZ, vUv, 0.0 ).a );
        if ( rr > 0.02 ) {
          vec3 s = c; float w = 1.0;
          float j = ign( gl_FragCoord.xy ) * 6.283;
          for ( int i = 1; i < 30; i ++ ) {
            float f = sqrt( float( i ) / 30.0 );
            float a = float( i ) * 2.39996 + j;
            vec2 u = vUv + vec2( cos( a ) / uAspect, sin( a ) ) * f * rr * 0.030;
            float rz = coc( textureLod( tZ, u, 0.0 ).a );
            float q = smoothstep( 0.0, 0.25, rz / max( rr, 0.001 ) - f * 0.6 + 0.2 );
            s += textureLod( tA, u, 0.0 ).rgb * q; w += q;
          }
          c = s / w;
        }
      }
      c = dis( lin( c ) + texture2D( tGlow, vUv ).rgb * uGlow );
      // Skin inside the two balls keeps its own colour: the hand's, and his.
      float own = smoothstep( 0.02, 0.08, c.r - c.g ) * smoothstep( - 0.02, 0.03, c.g - c.b ) * 0.8 * uTone.z, near = 0.0;
      if ( own > 0.0 ) {
        vec3 p = vec3( ( vUv * 2.0 - 1.0 ) * uProj.xy, - 1.0 ) * textureLod( tZ, vUv, 0.0 ).a;
        for ( int i = 0; i < 2; i ++ ) if ( uKeep[ i ].w > 0.0 ) {
          // Not the ground they stand on: sand is the colour of skin too.
          float y = dot( uUp, vec4( p, 1.0 ) ) - uFloor[ i ];
          near = max( near, ( 1.0 - smoothstep( 0.8, 1.0, distance( p, uKeep[ i ].xyz ) / uKeep[ i ].w ) ) * smoothstep( 0.03, 0.2, y ) );
        }
        own *= near;
      }
      c = grade( c, own );
      vec2 d = ( vUv - 0.5 ) * vec2( min( uAspect, 1.9 ) * 0.62, 1.0 );
      c *= 1.0 - 0.34 * uFilm * smoothstep( 0.30, 0.95, length( d ) );
      // Not the dither above: that one is orderly on purpose, and on a plain wall
      // the order shows as a weave.
      vec3 n = fract( vec3( gl_FragCoord.xyx + fract( uTime * 7.13 ) * 611.0 ) * 0.1031 );
      n += dot( n, n.yzx + 33.33 );
      float g = fract( ( n.x + n.y ) * n.z ) - 0.5;
      float y = dot( c, LUMA );
      c += g * 0.020 * uFilm * ( 1.0 - abs( y * 2.0 - 1.0 ) * 0.6 );
      gl_FragColor = vec4( c, 1.0 );
    }`);

  /* ----------------------------------------------------------------- sizes */
  let outW = 0;
  let outH = 0;
  let inW = 0;
  let inH = 0;
  /** False for the one frame after the small picture changed size. */
  let sameSize = false;
  let time = 0;

  /**
   * @param {number} w,h     the screen, in real pixels
   * @param {number} scale   how much of each side the scene is drawn at
   */
  function resize(w, h, scale) {
    const iw = Math.max(2, Math.round(w * scale));
    const ih = Math.max(2, Math.round(h * scale));
    if (outW !== w || outH !== h) {
      outW = w;
      outH = h;
      if (upscaler) upscaler.resize(w, h);
      for (let i = 0; i < GLOWS; i++) down[i].setSize(Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2)));
      for (let i = 0; i < GLOWS - 1; i++) up[i].setSize(Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2)));
    }
    if (inW === iw && inH === ih) return;
    inW = iw;
    inH = ih;
    sameSize = false;
    main.setSize(iw, ih);
    if (upscaler) upscaler.small(iw, ih);
    whole[0].setSize(iw, ih);
    whole[1].setSize(iw, ih);
    const hw = Math.max(1, iw >> 1);
    const hh = Math.max(1, ih >> 1);
    airA.setSize(hw, hh);
    airB.setSize(hw, hh);
    if (fine) for (const t of fine) t.setSize(iw, ih);
    common.uTexel.value.set(1 / iw, 1 / ih);
  }

  /* A raindrop is somewhere else entirely on the next frame. Anything that builds
   * a picture out of several frames takes it for a mistake and paints it out, so
   * the shower is left out of the small picture and drawn over the finished one,
   * which also leaves it as fine as the screen can show. */
  let showers = [];                    // rain and snow, and what is thrown up off a wet street
  const falling = [];                  // and which of them there are in this frame
  let any = false;
  const veil = new THREE.Scene();
  const streaks = [];
  /** @returns {boolean} is there weather at all? Found late, because the world is built after this is. */
  function findShower() {
    let found = false;
    for (let i = 0; i < showers.length; i++) {
      const m = showers[i](), s = streaks[i];
      s.visible = false;
      if (!m || !m.material.uniforms || !m.material.uniforms.uFar) continue;
      s.geometry = m.geometry;
      s.material = m.material;
      s.visible = found = true;
    }
    return found;
  }
  function drawShower(far) {
    const clear = renderer.autoClear;
    for (let i = 0; i < streaks.length; i++) {
      streaks[i].visible = falling[i];
      if (!falling[i]) continue;
      const m = streaks[i].material, u = m.uniforms;
      u.tFar.value = far;
      u.uFar.value.set(1 / outW, 1 / outH, 1);
      m.depthTest = false;
    }
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(veil, camera);
    renderer.autoClear = clear;
    for (let i = 0; i < streaks.length; i++) {
      if (!falling[i]) continue;
      const m = streaks[i].material, u = m.uniforms;
      m.depthTest = true;
      u.uFar.value.z = 0;
      u.tFar.value = null;
    }
  }

  /** Points three at the small picture. The scene is drawn between this and finish(). */
  function begin() {
    any = false;
    if (findShower()) for (let i = 0; i < showers.length; i++) {
      falling[i] = streaks[i].visible && showers[i]().visible;
      if (falling[i]) { showers[i]().visible = false; any = true; }
    }
    if (upscaler && !on.stretch) upscaler.nudge(inW, inH);
    renderer.setRenderTarget(main);
  }
  /** The scene is drawn. Gives the camera back exactly as it was. */
  function end() {
    if (upscaler && !on.stretch) upscaler.release();
    if (any) for (let i = 0; i < showers.length; i++) if (falling[i]) showers[i]().visible = true;
  }

  const _dir = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  /** Across into `b` and down again into `a`. The upscaler's memory does most of the smoothing, where there is one. */
  function smooth(a, b) {
    blur.uniforms.uWide.value = upscaler ? 2 : 4;
    blur.uniforms.tA.value = a.texture;
    blur.uniforms.uDir.value.set(1 / a.width, 0);
    pass(blur, b);
    blur.uniforms.tA.value = b.texture;
    blur.uniforms.uDir.value.set(0, 1 / a.height);
    pass(blur, a);
  }

  /**
   * @param {{post:number, taps:number, steps:number, studio?:boolean}} level  see TIERS in quality.js
   * @param {object} look   from look.js
   * @param {{time:number, focus:number, blur:number, dread:number, x:number, z:number, env:object, keep:THREE.Vector4[]}} o
   */
  function finishFrame(level, look, o) {
    const p = camera.projectionMatrix.elements;
    common.uProj.value.set(1 / p[0], 1 / p[5], camera.near, camera.far);
    // sixty-four frames of pattern, then round again: large numbers lose their fractions
    common.uFrame.value = (common.uFrame.value + 1) & 63;
    const e = camera.matrixWorld.elements;
    common.uUp.value.set(e[1], e[5], e[9], e[13]);
    time = o.time;
    const lens = want.lens;
    const air = film.resolve(o.dread, o.x, o.z, o.env);
    if (o.relit) o.relit.film(film.uniforms, air);
    const lit = sun.shadow.map && sun.shadow.map.depthTexture && look && look.beams > 0;
    const misty = lens && on.air && level.steps > 0 && lit && air.mist > 0;
    const shaded = lens && on.ao && level.taps > 0;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;

    const apart = !!fine && shaded && !!level.studio;
    if (apart) {
      const rays = airRays && on.rays && sun.castShadow && sun.shadow.map && sun.shadow.map.depthTexture && look && !look.gorge;
      const m = rays ? airRays : airPlain;
      m.uniforms.uTaps.value = Math.min(16, level.taps);
      if (rays) {
        const u = m.uniforms;
        const asks = answers() ? 1 : 0;
        if (m.defines.ANSWERS !== asks) { m.defines.ANSWERS = asks; m.needsUpdate = true; }
        u.uInvView.value.copy(camera.matrixWorld);
        u.uShadowM.value.copy(sun.shadow.matrix);
        u.tShadow.value = sun.shadow.map.depthTexture;
        u.uSunV.value.copy(sun.position).sub(sun.target.position).transformDirection(camera.matrixWorldInverse);
        // What is left of the light where there is no sun: the sky's share of it, for something that faces up.
        const c = join.uniforms.uSunless.value;
        for (let i = 0; i < 3; i++) {
          const sky = look.sh[0].getComponent(i) * 0.886 + look.sh[1].getComponent(i) * 1.02;
          const day = (i === 0 ? look.sun.r : i === 1 ? look.sun.g : look.sun.b) * look.sunI * 0.68;
          c.setComponent(i, Math.max(0.16, Math.min(1, sky / Math.max(1e-3, sky + day))));
        }
      }
      pass(m, fine[0]);
      smooth(fine[0], fine[1]);
    }
    if ((shaded && !apart) || misty) {
      const m = misty ? airBeams : airPlain;
      const u = m.uniforms;
      u.uTaps.value = shaded && !apart ? Math.min(16, level.taps) : 0;
      if (misty) {
        const asks = answers() ? 1 : 0;
        if (m.defines.ANSWERS !== asks) { m.defines.ANSWERS = asks; m.needsUpdate = true; }
        u.uSteps.value = Math.min(32, level.steps);
        if (fine) { u.uWalk.value = level.studio ? REACH_STUDIO : REACH; if (o.relit) u.uLeaf.value.fromArray(o.relit.now.leaf); }
        u.uInvView.value.copy(camera.matrixWorld);
        u.uShadowM.value.copy(sun.shadow.matrix);
        u.tShadow.value = sun.shadow.map.depthTexture;
        if (!u.tSmoke.value) u.tSmoke.value = smoke();
        u.uMist.value.set(air.mist, air.fall, air.bank, air.leaf);
        // The smoke repeats every thirty-two metres and a bit; so may its clock.
        u.uTime.value = time % 1000;
        _dir.copy(sun.position).sub(sun.target.position).normalize();
        u.uAcross.value.copy(_up).cross(_dir).normalize();
        u.uAlong.value.copy(_dir).cross(u.uAcross.value).normalize();
      }
      pass(m, airA);
      smooth(airA, airB);
    }

    const j = join.uniforms;
    j.uAO.value = shaded ? 1 : 0;
    j.uAir.value = misty ? 1 : 0;
    if (fine) j.uFine.value = apart ? 1 : 0;
    j.uFoam.value = o.env && o.env.scene === 'falls' ? 1 : 0;
    j.uSunV.value.copy(sun.position).sub(sun.target.position).transformDirection(camera.matrixWorldInverse);
    if (look) {
      j.uFog.value.set(look.near, look.far);
      const k = air.sun * Math.min(1.25, look.beams);
      j.uSunC.value.set(look.sun.r, look.sun.g, look.sun.b).multiplyScalar(k);
      j.uHaze.value.set(look.haze.r, look.haze.g, look.haze.b).multiplyScalar(0.5);
    }
    turn ^= 1;
    const now = whole[turn];
    pass(join, now);

    let out = now.texture;
    if (upscaler && !on.stretch) out = upscaler.run(now.texture, sameSize ? whole[turn ^ 1].texture : null, inW, inH);
    sameSize = true;

    const glowing = lens && on.glow && level.post > 0;
    const f = finish.uniforms;
    if (glowing) {
      first.uniforms.tA.value = out;
      first.uniforms.uT.value.set(1 / outW, 1 / outH);
      pass(first, down[0]);
      for (let i = 1; i < GLOWS; i++) {
        downM.uniforms.tA.value = down[i - 1].texture;
        downM.uniforms.uT.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
        pass(downM, down[i]);
      }
      let src = down[GLOWS - 1];
      for (let i = GLOWS - 2; i >= 0; i--) {
        upM.uniforms.tA.value = src.texture;
        upM.uniforms.tB.value = down[i].texture;
        upM.uniforms.uT.value.set(1 / src.width, 1 / src.height);
        pass(upM, up[i]);
        src = up[i];
      }
      f.tGlow.value = src.texture;
    } else f.tGlow.value = down[0].texture;
    f.uGlow.value = glowing ? 0.13 + (look ? look.night * 0.16 : 0) : 0;
    if (o.relit) f.uGlow.value *= o.relit.now.glow;

    f.tA.value = out;
    f.tZ.value = now.texture;
    f.uOut.value.set(1 / outW, 1 / outH);
    f.uSharp.value = !on.sharpen ? 0 : upscaler ? on.sharp : 0.4;
    f.uTone.value.z = lens && on.grade ? 1 : 0;
    f.uFilm.value = lens && on.film ? 1 : 0;
    f.uTime.value = time;
    f.uAspect.value = outW / outH;
    f.uFocus.value.set(o.focus || 6, lens ? o.blur || 0 : 0);
    if (o.keep) { f.uKeep.value[0].copy(o.keep[0]); f.uKeep.value[1].copy(o.keep[1]); f.uFloor.value.copy(o.floor); }
    pass(finish, null);
    if (any) drawShower(now.texture);
    renderer.shadowMap.autoUpdate = auto;
  }

  /* ------------------------------------------------------------- readiness */
  /** Every program this file may ask for, built while the loading card is still up. */
  async function warm() {
    const one = (m) => { const q = new THREE.Mesh(tri, m); q.frustumCulled = false; return q; };
    const set = (list) => { const s = new THREE.Scene(); for (const m of list) s.add(one(m)); return s; };
    airBeams.uniforms.tSmoke.value = smoke();
    // Built for the place they will be drawn: three keeps a program per kind of target.
    renderer.setRenderTarget(airA);
    const a = renderer.compileAsync(set([airPlain, airBeams, ...(airRays ? [airRays] : []), blur, join, first, downM, upM, ...(upscaler ? upscaler.materials : [])]), cam);
    const m = upscaler ? renderer.compileAsync(upscaler.motion.ready(), camera) : null;
    renderer.setRenderTarget(null);
    const b = renderer.compileAsync(set([finish]), cam);
    const s = findShower() ? renderer.compileAsync(veil, camera) : null;
    await Promise.all([a, b, m, s]);
    // three only looks at whether a program was any good the first time it is used.
    // Some of these wait for a dry day or a low sun, and a phone that chokes on one
    // must be found out now and not halfway through a run.
    const all = [...(findShower() ? streaks.filter((o) => o.visible).map((o) => o.material) : []), airPlain, airBeams, ...(airRays ? [airRays] : []), blur, join, first, downM, upM, finish, ...(upscaler ? upscaler.materials : [])];
    if (upscaler) for (const o of upscaler.motion.ready().children) all.push(o.material);
    for (const q of all) { const p = renderer.properties.get(q).currentProgram; if (p) p.getUniforms(); }
  }

  /** Are the pictures this draws into really there? Asked once, after they first are. */
  function sound() {
    const gl = renderer.getContext();
    let ok = true;
    for (const t of [main, whole[0], whole[1], airA, airB, ...(fine || []), down[0], ...(upscaler ? upscaler.targets : [])]) {
      renderer.setRenderTarget(t);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) ok = false;
    }
    renderer.setRenderTarget(null);
    return ok;
  }

  function dispose() {
    for (const t of [main, ...whole, airA, airB, ...(fine || []), ...down, ...up]) t.dispose();
    for (const m of [airPlain, airBeams, ...(airRays ? [airRays] : []), blur, join, first, downM, upM, finish]) m.dispose();
    if (airBeams.uniforms.tSmoke.value) airBeams.uniforms.tSmoke.value.dispose();
    if (upscaler) upscaler.dispose();
  }

  return {
    resize, begin, end, finish: finishFrame, warm, sound, dispose, on, upscaler, film,
    targets: { main, whole, airA },
    /** @param {...(() => (THREE.Mesh|null))} get  what is drawn last of all, in this order: what flies up, and rain or snow */
    over(...get) {
      showers = get;
      for (let i = streaks.length; i < get.length; i++) {
        const s = new THREE.Mesh();
        s.matrixAutoUpdate = s.frustumCulled = false;
        s.renderOrder = i;
        streaks.push(s); falling.push(false); veil.add(s);
      }
    },
    cut: () => { if (upscaler) upscaler.cut(); },
    get width() { return inW; },
    get height() { return inH; },
  };
}
