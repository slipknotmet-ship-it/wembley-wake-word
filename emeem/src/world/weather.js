import * as THREE from 'three';
import { SKY } from '../engine/atmosphere.js';
import { WIND_DIR, WIND_PARS, gustAt } from '../engine/matter.js';

/**
 * world/weather.js - rain and snow, as one draw call of streaks and flakes.
 *
 * Each drop owns a place in a box that follows the camera and wraps, so the
 * shower is endless and nothing is ever simulated on the CPU.
 *
 * THREE BOXES, one in the other. Snow is depth: a few big soft flakes close to the
 * lens, the thick of it where you run, and far off only a grain that thickens the
 * air. One box of one kind of flake is a screen saver.
 *
 * HOW MUCH is how MANY, not how transparent. Every drop has a number, and it is a
 * flake while there is enough snow for its number, a raindrop while there is enough
 * rain for it, counted from the other end, and nothing at all in between. So the
 * first snow is a flake here and a flake there, sleet is some of each, and no
 * shower ever switches on.
 */
/** Side, height, share of them all. The sides divide each other: see `drift`. */
const LAYERS = [[12, 10, 0.20], [24, 14, 0.46], [72, 24, 0.34]];
const WRAP = 72;
/** Once in so many seconds the clock starts again, and every drop is then where it was. */
const ROUND = 900;
/** How many at each setting. The lowest has fewer than it used to. */
const MANY = [1000, 1500, 2600, 4200];
const WHITE = new THREE.Color(1, 1, 1);

export function createWeather(tier = 2) {
  const count = MANY[MANY.length - 1];
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  const a = new Float32Array(count * 4);
  const b = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) a[i * 4 + k] = Math.random();
    a[i * 4 + 3] = (i * 0.6180339887) % 1;                // its number: evenly dealt, however many are drawn
    const r = Math.random();
    const L = r < LAYERS[0][2] ? 0 : r < LAYERS[0][2] + LAYERS[1][2] ? 1 : 2;
    const tall = LAYERS[L][1];
    // Both speeds are whole numbers of falls in a round of the clock.
    const snow = 1.0 + Math.random() * 1.0;
    const rain = 17 + Math.random() * 6;
    b[i * 4] = L;
    b[i * 4 + 1] = Math.round(snow * ROUND / tall) * tall / ROUND;
    b[i * 4 + 2] = Math.round(rain * ROUND / tall) * tall / ROUND;
    b[i * 4 + 3] = Math.random();
  }
  geo.setAttribute('aDrop', new THREE.InstancedBufferAttribute(a, 4));
  geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(b, 4));
  geo.instanceCount = MANY[tier] || count;
  const uniforms = {
    ...SKY,
    uTime: { value: 0 },
    uFlakes: { value: 0 },
    uRain: { value: 0 },
    uBlow: { value: new THREE.Vector4() },                // how far the wind has carried the flakes, and the drops
    uVel: { value: new THREE.Vector4() },                 // how fast it does, the same way round
    uRun: { value: new THREE.Vector3() },                 // how fast the camera goes
    uHaze: { value: new THREE.Vector2(20, 110) },
    uCol: { value: new THREE.Color(1, 1, 1) },
    uColS: { value: new THREE.Color(1, 1, 1) },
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
      attribute vec4 aDrop;      // where in its box, and its number
      attribute vec4 aKind;      // which box, its two speeds, luck
      uniform float uTime, uFlakes, uRain;
      uniform vec4 uBlow, uVel;
      uniform vec3 uRun, uFar;
      uniform vec2 uHaze;
      varying vec3 vQ;
      varying vec2 vA;
      ${WIND_PARS}
      // The nearest pace that fits a whole number of times into a round of the clock.
      float whole( float pace ) { return floor( pace * ${(ROUND / Math.PI / 2).toFixed(4)} + 0.5 ) / ${(ROUND / Math.PI / 2).toFixed(4)}; }
      void main() {
        float snow = ( uFlakes - aDrop.w ) * 14.0, rain = ( uRain - 1.0 + aDrop.w ) * 14.0;
        bool flake = snow > rain;
        float there = clamp( max( snow, rain ), 0.0, 1.0 );
        gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
        vQ = vec3( 0.0 ); vA = vec2( 0.0 );
        if ( there <= 0.0 ) return;
        vec3 b = aKind.x < 0.5 ? vec3( ${LAYERS[0][0]}.0, ${LAYERS[0][1]}.0, ${LAYERS[0][0]}.0 ) : aKind.x < 1.5 ? vec3( ${LAYERS[1][0]}.0, ${LAYERS[1][1]}.0, ${LAYERS[1][0]}.0 ) : vec3( ${LAYERS[2][0]}.0, ${LAYERS[2][1]}.0, ${LAYERS[2][0]}.0 );
        float luck = aKind.w;
        vec3 q = aDrop.xyz * b;
        q.y -= uTime * ( flake ? aKind.y : aKind.z );
        q.xz += flake ? uBlow.xy : uBlow.zw;
        vec3 at = mod( q - cameraPosition, b ) - b * 0.5;
        at.z -= b.z * 0.30;
        vec3 w = cameraPosition + at;
        vec3 vel = flake ? vec3( uVel.x, - aKind.y, uVel.y ) : vec3( uVel.z, - aKind.z, uVel.w );
        if ( flake ) {
          // A flake has no weight to speak of. It rocks on its way down, and every gust
          // that comes across the ground takes it along before the rest of the air.
          vec2 sway = vec2( sin( uTime * whole( 0.8 + luck * 0.9 ) + luck * 40.0 ), cos( uTime * whole( 0.6 + aDrop.x ) + aDrop.y * 40.0 ) );
          w.xz += sway * 0.34 + WIND * gustAt( w.xz ) * ( 0.6 + 1.2 * aDrop.x );
          vel.xz += sway.yx * 0.3;
        }
        float dist = distance( w, cameraPosition );
        vec3 v = ( w - cameraPosition ) / dist;
        // Everything is drawn along the way it goes past the lens: a flake a hair longer
        // than it is wide when you stand, and a dash when you run into it.
        vec3 past = vel - uRun;
        past -= v * dot( past, v );
        float fast = max( length( past ), 0.001 );
        vec3 along = past / fast;
        vec3 side = cross( v, along );
        // Small ones and large ones, and now and then one that is three stuck together.
        float size = aKind.x < 0.5 ? mix( 0.010, 0.034, luck * luck ) : aKind.x < 1.5 ? mix( 0.018, 0.054, luck * luck * luck ) : mix( 0.036, 0.066, luck * luck );
        float wid = flake ? size : 0.0055;
        float len = flake ? size + fast * 0.0032 : 0.31;
        // No thinner than a pixel can show: it is made wider and fainter by as much.
        float px = dist / max( projectionMatrix[ 1 ][ 1 ], 0.1 ) * ( uFar.z > 0.5 ? uFar.y : 0.00125 );
        float fat = max( wid, px * ( flake ? 0.85 : 0.5 ) );
        float thin = flake ? ( wid / fat ) * ( size / len ) : wid / fat;
        w += side * position.x * fat + along * position.y * max( len, fat );
        vQ = vec3( position.xy, flake ? 1.0 + luck * 9.0 : 0.0 );
        // Close to the lens it is out of focus: bigger, and you look through it.
        float lens = smoothstep( 0.5, 2.6, dist );
        float haze = 1.0 - 0.85 * smoothstep( uHaze.x, uHaze.y, dist );
        vA = vec2( there * lens * haze * thin * step( 0.02, w.y ) * smoothstep( 0.0, 0.12, 0.5 - abs( at.y / b.y ) ), flake ? 1.0 : 0.0 );
        gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol, uColS;
      uniform sampler2D tFar;
      uniform vec3 uFar;
      varying vec3 vQ;
      varying vec2 vA;
      void main() {
        if ( uFar.z > 0.5 && texture2D( tFar, gl_FragCoord.xy * uFar.xy ).a < 1.0 / gl_FragCoord.w ) discard;
        vec2 q = vQ.xy;
        if ( vA.y > 0.5 ) {
          // Not a disc: a tuft of crystals, thick in one place and frayed in another.
          float s = vQ.z * 2.1;
          vec2 o = vec2( sin( s * 3.0 ), cos( s * 5.0 ) ) * 0.34;
          float r = min( length( q - o ) * 1.45, length( q + o * 0.8 ) * 1.7 );
          r = mix( r, length( q ), 0.35 );
          float e = smoothstep( 1.0, 0.25, r ) * ( 1.0 - smoothstep( 0.7, 1.0, dot( q, q ) ) );
          gl_FragColor = vec4( uColS, e * 0.88 * vA.x );
        } else gl_FragColor = vec4( uCol, ( 1.0 - abs( q.x ) ) * ( 1.0 - q.y * q.y ) * 0.42 * vA.x );
      }`,
  });
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'weather';
  mesh.frustumCulled = false;
  mesh.renderOrder = 60;
  mesh.visible = false;

  const at = new THREE.Vector3();
  const run = new THREE.Vector3();
  let last = -1;
  let gust = 0;
  const wrap = (v) => ((v % WRAP) + WRAP) % WRAP;
  return {
    mesh,
    setTier(t) { geo.instanceCount = MANY[Math.max(0, Math.min(3, t | 0))]; },
    /**
     * @param {number} time      seconds, up to an hour and round again
     * @param {object} look      engine/look.js: what falls, and the light it falls in
     * @param {THREE.Camera} camera
     */
    update(time, look, camera) {
      const on = look ? look.flakes + look.rain : 0;
      const dt = Math.min(0.1, Math.max(0, time - last));
      last = time;
      if (camera) {
        // How fast the lens goes. Cut from one place to another is not fast, it is nothing.
        run.copy(camera.position).sub(at);
        at.copy(camera.position);
        if (dt > 0.001 && run.length() < 2) uniforms.uRun.value.lerp(run.multiplyScalar(1 / dt), 0.25);
        else uniforms.uRun.value.set(0, 0, 0);
      }
      mesh.visible = on > 0.004;
      if (!mesh.visible) return;
      uniforms.uTime.value = time % ROUND;
      uniforms.uFlakes.value = look.flakes;
      uniforms.uRain.value = look.rain;
      // The wind comes in gusts, and how far it has blown is summed up here, so that it
      // can pick up and drop and never pull a flake back to where it has been.
      const g = gustAt(at.x, at.z);
      gust += (g / Math.max(look.wind, 0.2) - gust) * Math.min(1, dt * 1.2);
      const snow = 0.3 + look.wind * (0.45 + 2.1 * gust);
      const rain = 0.7 + look.wind * (0.9 + 2.0 * gust);
      const V = uniforms.uVel.value.set(WIND_DIR.x * snow, WIND_DIR.y * snow, WIND_DIR.x * rain, WIND_DIR.y * rain);
      const B = uniforms.uBlow.value;
      B.set(wrap(B.x + V.x * dt), wrap(B.y + V.y * dt), wrap(B.z + V.z * dt), wrap(B.w + V.w * dt));
      uniforms.uHaze.value.set(look.near, look.far);
      const C = uniforms.uCol.value.copy(look.haze).convertLinearToSRGB();
      uniforms.uColS.value.copy(C).lerp(WHITE, 0.55 - 0.3 * look.night);
      C.lerp(WHITE, 0.35);
    },
  };
}
