import * as THREE from 'three';

/**
 * engine/post.js - what a lens and the air do to a picture, for computers.
 *
 * Four things separate a lit scene from a photograph of one:
 *
 *   contact   light fails to reach into corners. Measured from the depth buffer,
 *             everywhere at once, so grass has depth and feet touch the ground.
 *   air       in a misty wood you see the sunbeams themselves. Each pixel walks
 *             toward its surface asking the shadow map "is it lit HERE?".
 *   glare     bright things bleed, because no lens is perfect.
 *   film      a gentle curve, a darker rim, a little grain.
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

export function createPost(renderer, camera, sun) {
  const size = new THREE.Vector2(1, 1);
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  scene.add(quad);
  function pass(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
  }
  const mat = (name, uniforms, fragmentShader, defines = {}) => new THREE.ShaderMaterial({
    name, defines, uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
  });

  const half = (o) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
  const main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, colorSpace: THREE.SRGBColorSpace });
  main.isXRRenderTarget = true;
  main.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const airA = half();
  const airB = half();
  const LEVELS = 6;
  const down = Array.from({ length: LEVELS }, () => half());
  const up = Array.from({ length: LEVELS - 1 }, () => half());

  const common = {
    tDepth: { value: main.depthTexture },
    uProj: { value: new THREE.Vector4() },          // to unproject: 1/P00, 1/P11, near, far
    uTexel: { value: new THREE.Vector2() },
  };
  const DEPTH = /* glsl */`
    uniform highp sampler2D tDepth; uniform vec4 uProj; uniform vec2 uTexel;
    float linZ( float d ) { return uProj.z * uProj.w / ( uProj.w - d * ( uProj.w - uProj.z ) ); }
    vec3 viewAt( vec2 uv ) { float z = linZ( textureLod( tDepth, uv, 0.0 ).r ); return vec3( ( uv * 2.0 - 1.0 ) * uProj.xy * z, - z ); }`;

  /* ------------------------------------------------ contact shade and air */
  // Two programs, not one with a switch in it: a shadow sampler with nothing
  // bound makes the whole draw fail, and a failed draw here is a black world.
  const makeAir = (beams) => mat(`post-air-${beams}`, {
    ...common,
    uFrame: { value: 0 },
    uInvView: { value: new THREE.Matrix4() },
    uShadowM: { value: new THREE.Matrix4() },
    tShadow: { value: null },
  }, /* glsl */`
    varying vec2 vUv;
    ${DEPTH}
    ${DITHER}
    
    #if BEAMS
    uniform mat4 uInvView; uniform mat4 uShadowM; uniform highp sampler2DShadow tShadow;
    #endif

    void main() {
      float raw = textureLod( tDepth, vUv, 0.0 ).r;
      vec3 p = viewAt( vUv );
      float dither = ign( gl_FragCoord.xy );
      float ao = 1.0;
      if ( raw < 0.99999 && - p.z < 90.0 ) {
        // The surface's facing, from whichever neighbours are really on it.
        vec3 r = viewAt( vUv + vec2( uTexel.x, 0.0 ) ), l = viewAt( vUv - vec2( uTexel.x, 0.0 ) );
        vec3 t = viewAt( vUv + vec2( 0.0, uTexel.y ) ), b = viewAt( vUv - vec2( 0.0, uTexel.y ) );
        vec3 dx = abs( r.z - p.z ) < abs( p.z - l.z ) ? r - p : p - l;
        vec3 dy = abs( t.z - p.z ) < abs( p.z - b.z ) ? t - p : p - b;
        vec3 n = normalize( cross( dx, dy ) );
        float occ = 0.0;
        // A tight ring for creases and a wide one for "under the log".
        for ( int i = 0; i < 14; i ++ ) {
          float f = ( float( i ) + dither ) / 14.0;
          float rad = mix( 0.10, 1.55, f * f );
          float a = ( float( i ) + dither ) * 2.39996;
          vec2 o = vec2( cos( a ), sin( a ) ) * rad / ( - p.z * uProj.xy * 2.0 );
          vec3 s = viewAt( vUv + clamp( o, -0.25, 0.25 ) ) - p;
          float d = length( s );
          float c = max( 0.0, dot( s, n ) / ( d + 1e-4 ) - 0.10 );
          occ += c * ( 1.0 - smoothstep( rad * 0.9, rad * 2.2 + 0.15, d ) );
        }
        ao = clamp( 1.0 - occ / 14.0 * 2.7, 0.0, 1.0 );
        ao = mix( ao, 1.0, smoothstep( 45.0, 90.0, - p.z ) );
      }
      float lit = 0.0, seen = 0.0;
      #if BEAMS
      {
        vec3 a = ( uInvView * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        vec3 w = ( uInvView * vec4( p, 1.0 ) ).xyz - a;
        float len = min( length( w ), 46.0 );
        w = normalize( w );
        const int N = 26;
        for ( int i = 0; i < N; i ++ ) {
          float d = len * ( float( i ) + dither ) / float( N );
          vec3 q = a + w * d;
          // Mist lies low, and thins as it rises.
          float dens = exp( - max( q.y, 0.0 ) * 0.10 );
          vec4 s = uShadowM * vec4( q, 1.0 );
          s.xyz /= s.w;
          float v = 1.0;
          if ( all( greaterThan( s.xy, vec2( 0.002 ) ) ) && all( lessThan( s.xy, vec2( 0.998 ) ) ) && s.z < 1.0 ) v = texture( tShadow, vec3( s.xy, s.z - 0.0012 ) );
          lit += v * dens; seen += dens;
        }
        lit *= len / float( N ); seen *= len / float( N );
      }
      #endif
      gl_FragColor = vec4( ao, lit, seen, - p.z );
    }`, { BEAMS: beams });
  const airPlain = makeAir(0);
  const airBeams = makeAir(1);

  const blur = mat('post-blur', { tA: { value: null }, uDir: { value: new THREE.Vector2() } }, /* glsl */`
    varying vec2 vUv; uniform sampler2D tA; uniform vec2 uDir;
    void main() {
      vec4 c = texture2D( tA, vUv );
      vec3 s = c.rgb; float w = 1.0;
      for ( int i = - 4; i <= 4; i ++ ) {
        if ( i == 0 ) continue;
        vec4 q = texture2D( tA, vUv + uDir * float( i ) );
        // Never blur across an edge: the far side is a different object.
        float k = exp( - float( i * i ) * 0.09 ) * max( 0.0, 1.0 - abs( q.a - c.a ) / ( 0.06 * c.a + 0.05 ) );
        s += q.rgb * k; w += k;
      }
      gl_FragColor = vec4( s / w, c.a );
    }`);

  /* ------------------------------------------------------------- the glare */
  const first = mat('post-bright', { tA: { value: null } }, /* glsl */`
    varying vec2 vUv; uniform sampler2D tA;
    void main() {
      vec3 c = min( texture2D( tA, vUv ).rgb, vec3( 1.0 ) );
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
    ...common,
    tA: { value: main.texture }, tAir: { value: airA.texture }, tGlow: { value: null },
    uAO: { value: 1 }, uGlow: { value: 0.16 }, uBeams: { value: 0 }, uBeamC: { value: new THREE.Vector3(1, 1, 1) }, uSunV: { value: new THREE.Vector3(0, 0, -1) },
    uTime: { value: 0 }, uAspect: { value: 1 }, uFog: { value: new THREE.Vector2(20, 100) },
    uFocus: { value: new THREE.Vector2(6, 0) },     // distance in focus, and how strongly the rest is not
  }, /* glsl */`
    varying vec2 vUv;
    ${DEPTH}
    ${DITHER}
    uniform sampler2D tA; uniform sampler2D tAir; uniform sampler2D tGlow;
    uniform float uAO; uniform float uGlow; uniform float uBeams; uniform vec3 uBeamC; uniform vec3 uSunV; uniform float uTime; uniform float uAspect; uniform vec2 uFog; uniform vec2 uFocus;
    vec3 lin( vec3 c ) { return c * ( c * ( c * 0.305306011 + 0.682171111 ) + 0.012522878 ); }
    vec3 dis( vec3 c ) { return max( 1.055 * pow( max( c, 0.0 ), vec3( 0.41666 ) ) - 0.055, 0.0 ); }
    float coc( float z ) { return clamp( abs( z - uFocus.x ) / ( z + 0.5 ) - 0.10, 0.0, 1.0 ) * uFocus.y; }
    vec4 airUp( float z ) {
      // The contact pass is half size: take the samples that are on this surface.
      vec4 s = vec4( 0.0 ); float w = 0.0;
      vec2 t = uTexel * 1.5;
      for ( int i = 0; i < 4; i ++ ) {
        vec4 q = texture2D( tAir, vUv + t * vec2( i < 2 ? - 0.5 : 0.5, ( i & 1 ) == 0 ? - 0.5 : 0.5 ) );
        float k = 1.0 / ( 0.02 + abs( q.a - z ) / z );
        s += q * k; w += k;
      }
      return s / w;
    }
    void main() {
      float raw = textureLod( tDepth, vUv, 0.0 ).r;
      float z = linZ( raw );
      vec3 c = texture2D( tA, vUv ).rgb;
      // Four neighbours: a whisper of sharpening, the way every camera does it.
      vec3 nb = texture2D( tA, vUv + vec2( uTexel.x, 0.0 ) ).rgb + texture2D( tA, vUv - vec2( uTexel.x, 0.0 ) ).rgb + texture2D( tA, vUv + vec2( 0.0, uTexel.y ) ).rgb + texture2D( tA, vUv - vec2( 0.0, uTexel.y ) ).rgb;
      c = clamp( c + ( c - nb * 0.25 ) * 0.22, 0.0, 1.0 );
      if ( uFocus.y > 0.001 ) {
        float r = coc( z );
        if ( r > 0.02 ) {
          vec3 s = c; float w = 1.0;
          float j = ign( gl_FragCoord.xy ) * 6.283;
          for ( int i = 1; i < 30; i ++ ) {
            float f = sqrt( float( i ) / 30.0 );
            float a = float( i ) * 2.39996 + j;
            vec2 u = vUv + vec2( cos( a ) / uAspect, sin( a ) ) * f * r * 0.030;
            float rz = coc( linZ( textureLod( tDepth, u, 0.0 ).r ) );
            float k = smoothstep( 0.0, 0.25, rz / max( r, 0.001 ) - f * 0.6 + 0.2 );
            s += texture2D( tA, u ).rgb * k; w += k;
          }
          c = s / w;
        }
      }
      vec4 q = airUp( z );
      vec3 l = lin( c );
      float solid = raw < 0.99999 ? 1.0 - smoothstep( uFog.x, uFog.y, z ) : 0.0;
      l *= mix( 1.0, pow( q.r, 1.15 ), uAO * solid );
      if ( uBeams > 0.0 ) {
        // Mist throws light onward far more than sideways, so the beams live in
        // the part of the picture that faces the sun. The air standing in shade
        // is taken away by the same measure: it is the dark between the beams
        // that makes them beams, and light alone only makes the picture paler.
        float toward = pow( clamp( dot( normalize( vec3( ( vUv * 2.0 - 1.0 ) * uProj.xy, - 1.0 ) ), uSunV ) * 0.5 + 0.5, 0.0, 1.0 ), 3.0 );
        float open = q.g / max( q.b, 0.001 );
        float depthK = 1.0 - exp( - q.b * 0.055 );
        l *= mix( 1.0, mix( 0.62, 1.0, open ), depthK * min( uBeams * 0.35, 1.0 ) );
        l += uBeamC * open * open * depthK * uBeams * ( 0.010 + 0.075 * toward );
      }
      l += texture2D( tGlow, vUv ).rgb * uGlow;
      c = dis( l );
      // Film: a soft shoulder and toe, a dark rim, and grain that lives in the mid tones.
      c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.20 );
      vec2 d = ( vUv - 0.5 ) * vec2( min( uAspect, 1.9 ) * 0.62, 1.0 );
      c *= 1.0 - 0.34 * smoothstep( 0.30, 0.95, length( d ) );
      float g = ign( gl_FragCoord.xy + fract( uTime * 7.13 ) * 611.0 ) - 0.5;
      float y = dot( c, vec3( 0.299, 0.587, 0.114 ) );
      c += g * 0.022 * ( 1.0 - abs( y * 2.0 - 1.0 ) * 0.6 );
      gl_FragColor = vec4( c, 1.0 );
    }`);

  function resize(w, h) {
    if (size.x === w && size.y === h) return;
    size.set(w, h);
    main.setSize(w, h);
    const hw = Math.max(1, w >> 1);
    const hh = Math.max(1, h >> 1);
    airA.setSize(hw, hh);
    airB.setSize(hw, hh);
    for (let i = 0; i < LEVELS; i++) down[i].setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)));
    for (let i = 0; i < LEVELS - 1; i++) up[i].setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)));
    common.uTexel.value.set(1 / w, 1 / h);
  }

  /**
   * @param {number} level  2: contact shade and glare. 3: and the air itself.
   * @param {object} look   from look.js
   * @param {{time:number, focus:number, blur:number}} o
   */
  function finishFrame(level, look, o) {
    const p = camera.projectionMatrix.elements;
    common.uProj.value.set(1 / p[0], 1 / p[5], camera.near, camera.far);
    const beams = level >= 3 && look && sun.shadow.map && sun.shadow.map.depthTexture ? look.beams : 0;
    const rich = level >= 2;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    if (rich) {
      const air = beams > 0 ? airBeams : airPlain;
      const u = air.uniforms;
      u.uInvView.value.copy(camera.matrixWorld);
      u.uShadowM.value.copy(sun.shadow.matrix);
      if (beams > 0) u.tShadow.value = sun.shadow.map.depthTexture;
      pass(air, airA);
      blur.uniforms.tA.value = airA.texture;
      blur.uniforms.uDir.value.set(1 / airA.width, 0);
      pass(blur, airB);
      blur.uniforms.tA.value = airB.texture;
      blur.uniforms.uDir.value.set(0, 1 / airA.height);
      pass(blur, airA);
    }
    first.uniforms.tA.value = main.texture;
    pass(first, down[0]);
    for (let i = 1; i < LEVELS; i++) {
      downM.uniforms.tA.value = down[i - 1].texture;
      downM.uniforms.uT.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
      pass(downM, down[i]);
    }
    let src = down[LEVELS - 1];
    for (let i = LEVELS - 2; i >= 0; i--) {
      upM.uniforms.tA.value = src.texture;
      upM.uniforms.tB.value = down[i].texture;
      upM.uniforms.uT.value.set(1 / src.width, 1 / src.height);
      pass(upM, up[i]);
      src = up[i];
    }
    const f = finish.uniforms;
    f.tGlow.value = src.texture;
    f.uAO.value = rich ? 1 : 0;
    f.uBeams.value = beams;
    f.uSunV.value.copy(sun.position).sub(sun.target.position).transformDirection(camera.matrixWorldInverse);
    if (look) {
      f.uBeamC.value.set(look.sun.r, look.sun.g, look.sun.b);
      f.uFog.value.set(look.near, look.far);
      f.uGlow.value = 0.13 + look.night * 0.16;
    }
    f.uTime.value = o.time;
    f.uAspect.value = size.x / size.y;
    f.uFocus.value.set(o.focus || 6, o.blur || 0);
    pass(finish, null);
    renderer.shadowMap.autoUpdate = auto;
  }

  return { target: main, resize, finish: finishFrame };
}
