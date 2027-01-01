import * as THREE from 'three';

/**
 * world/weather.js - rain and snow, as one draw call of streaks or flakes.
 *
 * Each drop owns a column in a box that follows the camera and wraps, so the
 * shower is endless and nothing is ever simulated on the CPU.
 */
const BOX = 22;
const TALL = 13;
const WHITE = new THREE.Color(1, 1, 1);

export function createWeather(count = 1100) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  const a = new Float32Array(count * 4);
  for (let i = 0; i < a.length; i++) a[i] = Math.random();
  geo.setAttribute('aDrop', new THREE.InstancedBufferAttribute(a, 4));
  geo.instanceCount = count;
  const uniforms = {
    uTime: { value: 0 },
    uSnowing: { value: 0 },
    uAmount: { value: 0 },
    uCol: { value: new THREE.Color(1, 1, 1) },
    // Set by engine/post.js, which draws the shower last, straight on the screen:
    // how far away everything is, one over the screen's size, and whether to look.
    tFar: { value: null },
    uFar: { value: new THREE.Vector3(1, 1, 0) },
  };
  const m = new THREE.ShaderMaterial({
    name: 'weather',
    uniforms,
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    vertexShader: /* glsl */`
      attribute vec4 aDrop;
      uniform float uTime, uSnowing, uAmount;
      varying vec2 vQ;
      varying float vA;
      void main() {
        float speed = mix( 17.0 + aDrop.w * 6.0, 1.5 + aDrop.w * 1.1, uSnowing );
        vec3 c = cameraPosition;
        vec3 q = vec3( aDrop.x * ${BOX}.0, aDrop.y * ${TALL}.0 - uTime * speed, aDrop.z * ${BOX}.0 );
        q.xz += uSnowing * vec2( sin( uTime * 0.9 + aDrop.w * 20.0 ), cos( uTime * 0.7 + aDrop.x * 20.0 ) ) * 0.6;
        q.x += ( 1.0 - uSnowing ) * uTime * 1.6;
        vec3 b = vec3( ${BOX}.0, ${TALL}.0, ${BOX}.0 );
        vec3 at = mod( q - c, b ) - b * 0.5;
        at.z -= ${BOX}.0 * 0.28;
        vec3 w = c + at;
        vec3 v = normalize( at );
        vec3 fall = mix( normalize( vec3( 0.09, - 1.0, 0.0 ) ), vec3( 0.0, - 1.0, 0.0 ), uSnowing );
        vec3 side = normalize( cross( fall, v ) );
        float len = mix( 0.62, 0.055, uSnowing ), wid = mix( 0.011, 0.055, uSnowing );
        w += side * position.x * wid - fall * position.y * len;
        vQ = vec2( position.x * 2.0, position.y * 2.0 - 1.0 );
        vA = uAmount * smoothstep( 0.6, 2.5, length( at ) ) * step( 0.02, w.y );
        gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol;
      uniform float uSnowing;
      uniform sampler2D tFar;
      uniform vec3 uFar;
      varying vec2 vQ;
      varying float vA;
      void main() {
        if ( uFar.z > 0.5 && texture2D( tFar, gl_FragCoord.xy * uFar.xy ).a < 1.0 / gl_FragCoord.w ) discard;
        float a = mix( ( 1.0 - abs( vQ.x ) ) * ( 1.0 - vQ.y * vQ.y ) * 0.34, smoothstep( 1.0, 0.35, length( vQ ) ) * 0.85, uSnowing );
        gl_FragColor = vec4( uCol, a * vA );
      }`,
  });
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'weather';
  mesh.frustumCulled = false;
  mesh.renderOrder = 60;
  mesh.visible = false;
  return {
    mesh,
    update(time, look) {
      const on = look ? Math.max(look.snow, look.wet > 0.6 ? 1 : 0) : 0;
      mesh.visible = on > 0;
      if (!on) return;
      uniforms.uTime.value = time % 1000;
      uniforms.uSnowing.value = look.snow > 0.5 ? 1 : 0;
      uniforms.uAmount.value = on;
      uniforms.uCol.value.copy(look.haze).convertLinearToSRGB().lerp(WHITE, 0.35);
    },
  };
}
