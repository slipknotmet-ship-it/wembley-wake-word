import * as THREE from 'three';
import { SKY } from './atmosphere.js';

/**
 * engine/upscale.js - a big sharp picture out of a small cheap one.
 *
 * The graphics chip spends nearly all its time deciding the colour of pixels, so
 * the way to a better picture is to decide fewer of them and lose nothing. The
 * scene is drawn small, and each frame the camera is nudged by a fraction of a
 * pixel, a different fraction every time. No single frame has the detail, but
 * sixteen in a row have looked at sixteen different places inside every pixel,
 * and this file puts them back together at full size.
 *
 *   where was it   Every pixel finds where the surface it shows was on screen
 *                  last frame, from its depth and the two cameras. The hand, the
 *                  Protector and whoever else has registered move on their own,
 *                  so inside their spheres their own step is taken off as well.
 *   is it still so The old colour must look like something in the new picture's
 *                  neighbourhood. If it does not, whatever was there has gone,
 *                  and it is pulled back to what is there now. That is the whole
 *                  defence against trails.
 *   how sure       Each pixel remembers how much it has seen. A new sample that
 *                  landed right on it counts for a lot, one that landed between
 *                  pixels counts for little, and a pixel that has seen nothing
 *                  is filled in smoothly from its neighbours.
 *
 * It is also the antialiasing: an edge looked at from sixteen places is smooth.
 */

const MOVERS = 12;
/** Of those, how many are kept for swarms, and how near one of a swarm must be. Metres. */
const SWARM = 6;
const SWARM_NEAR = 16;
/** Farther than this in one frame is not movement, it is a teleport. Metres. */
const LEAP = 3;
/** Reading a shade sharper still than the full-size picture would: the memory smooths it. */
const LEAN = -1.0;
/** View distance written for the sky, which has none. */
export const SKY_Z = 6e4;

/**
 * SHARPER PHOTOGRAPHS. A picture drawn at two thirds size asks every texture for
 * its two-thirds copy, and no amount of remembering brings back what was never
 * looked at. So while the scene is drawn small, textures are read as if it were
 * drawn full size, which shimmers in one frame and is exactly right over many.
 *
 * There is no switch for this in WebGL, only an extra argument on each read. So
 * every read in every material goes through one of these, by way of a chunk three
 * puts at the top of all of them. uMip is 0 whenever the scene is drawn at the
 * size it is shown, and then this changes nothing at all.
 */
SKY.uMip = { value: 0 };             // shared with every material, the way the sky is
THREE.ShaderChunk.common += /* glsl */`
#ifndef attribute
// Only the fragment half: a vertex has no neighbours to judge a size from, and
// three defines the word above in vertex programs alone.
uniform float uMip;
vec4 mipRead( sampler2D s, vec2 p ) { return texture( s, p, uMip ); }
vec4 mipRead( sampler2D s, vec2 p, float b ) { return texture( s, p, uMip + b ); }
vec4 mipRead( sampler2DArray s, vec3 p ) { return texture( s, p, uMip ); }
vec4 mipRead( sampler3D s, vec3 p ) { return texture( s, p ); }
vec4 mipRead( samplerCube s, vec3 p ) { return texture( s, p ); }
float mipRead( sampler2DShadow s, vec3 p ) { return texture( s, p ); }
float mipRead( samplerCubeShadow s, vec4 p ) { return texture( s, p ); }
#undef texture2D
#define texture2D mipRead
#define texture mipRead
#endif
`;

/** A low-discrepancy sequence: every new point lands in the biggest gap left. */
function halton(i, base) {
  let f = 1;
  let r = 0;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}
const NUDGE = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

/**
 * Can this device draw into half-float pictures? Asked of a throwaway context,
 * because the answer decides whether the real one is made with multisampling,
 * and that can only be decided once.
 */
export function canDrawHalfFloat() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const has = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    let ok = false;
    if (has) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 8, 8, 0, gl.RGBA, gl.HALF_FLOAT, null);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    }
    // Phones allow a page only so many of these at once. Hand it straight back.
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return ok;
  } catch {
    return false;
  }
}

/**
 * @param {object} fx      { mat, pass, half } from post.js: how a full-screen pass is made and run
 * @param {THREE.PerspectiveCamera} camera
 */
export function createUpscaler(fx, camera) {
  const past = [fx.half(), fx.half()];
  let turn = 0;
  let w = 0;
  let h = 0;

  /** Open to the suites, which are how these numbers were chosen. */
  const tune = { lean: LEAN, swarm: true };
  let frame = 0;
  /** Frames since the last cut. 0 means there is nothing behind this one. */
  let age = 0;
  const jit = new THREE.Vector4();               // this frame's nudge, then last frame's, in small pixels
  const keepProj = new THREE.Matrix4();
  const keepProjInv = new THREE.Matrix4();
  const wasProj = new THREE.Matrix4();
  const wasView = new THREE.Matrix4();
  const wasVP = new THREE.Matrix4();
  const wasAt = new THREE.Vector3();
  const wasQ = new THREE.Quaternion();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _at = new THREE.Vector3();
  const _v4 = new THREE.Vector4();
  const _back = new THREE.Matrix4();

  /* ------------------------------------------------------- things that move */
  const movers = [];
  /**
   * Tells the picture that something moves by itself, so that it is followed
   * instead of smeared.
   * @param {() => ({x:number,y:number,z:number}|null)} getPos  the point on the
   *   ground it stands on, or null while it is away
   * @param {number|(() => number)} radius  metres. The ball stands on that point
   *   and sinks half its radius into the ground, and the ground itself is left out.
   * @param {THREE.Object3D|(() => THREE.Object3D|null)} [body]  what to follow it by. With
   *   one, turning, leaning and bobbing are followed too, not only going somewhere.
   * @returns {() => void} call it to stop following
   */
  function addMover(getPos, radius, body) {
    const m = {
      getPos, radius: typeof radius === 'function' ? radius : () => radius, body: typeof body === 'function' ? body : () => body || null,
      x: 0, y: 0, z: 0, known: false, pose: new THREE.Matrix4(), had: null,
    };
    movers.push(m);
    return () => { const i = movers.indexOf(m); if (i >= 0) movers.splice(i, 1); };
  }

  /* Sweets: small things in great number that bob and spin on the spot. Only the
   * nearest are followed. Each gets a card with its last pose the first time it
   * comes near, and keeps the card, so nothing is made while you play after that. */
  const swarms = [];
  const cards = new Map();
  const near = Array.from({ length: SWARM }, () => ({ o: null, far: 0 }));
  /** @param {() => (THREE.Object3D|null)} getGroup  its meshes, direct children only, are followed */
  function addSwarm(getGroup) { swarms.push(getGroup); }

  const u = {
    tNow: { value: null }, tWas: { value: null }, tPast: { value: null },
    uIn: { value: new THREE.Vector4() }, uOut: { value: new THREE.Vector4() },
    uJit: { value: jit }, uProj: fx.common.uProj,
    uBack: { value: new THREE.Matrix4() },
    uUp: fx.common.uUp,
    uFresh: { value: 1 }, uHadZ: { value: 0 },
    uCount: { value: 0 },
    uMover: { value: Array.from({ length: MOVERS }, () => new THREE.Vector4()) },
    uMoved: { value: Array.from({ length: MOVERS }, () => new THREE.Matrix4()) },
    // Height of its floor, and how many frames a pixel of it may remember.
    uFloor: { value: Array.from({ length: MOVERS }, () => new THREE.Vector2()) },
    // All of these were chosen by measuring against the same frame drawn with
    // sixteen samples a pixel, standing and running: see tools/lens.mjs.
    // How narrow the sharp look at the new picture is, how fast a sample counts
    // for less the farther it landed, and how far from its neighbours a
    // remembered colour may stray, at rest and on the move.
    uTune: { value: new THREE.Vector4(1.2, 0.8, 1.6, 1.0) },
    // Frames a pixel may remember: standing still, moving across the picture,
    // on something that moves by itself, and on one of a swarm, which is stiff.
    uLong: { value: 20 }, uShort: { value: 4 }, uQuick: { value: 2 }, uStiff: { value: 6 },
    // What is left of that memory where something else stood in front a frame
    // ago, and where the remembered colour had to be pulled back.
    uHide: { value: 0.15 }, uClip: { value: 0.45 },
    // Him, or the grass he runs through? "Him" is believed when it fits this
    // well, and otherwise unless the grass fits twice as well.
    uPick: { value: new THREE.Vector2(2.5, 0.5) },
    uSoft: { value: 0.6 },
    // How much is forgotten when the remembered hue is the wrong one, and how
    // far off it has to be before that starts.
    uHue: { value: new THREE.Vector2(0.85, 0.05) },
  };

  const mat = fx.mat('post-upscale', u, /* glsl */`
    varying vec2 vUv;
    uniform sampler2D tNow; uniform sampler2D tWas; uniform sampler2D tPast;
    uniform vec4 uIn; uniform vec4 uOut; uniform vec4 uJit; uniform vec4 uProj; uniform vec4 uUp; uniform vec4 uTune; uniform vec2 uPick; uniform vec2 uHue;
    uniform float uLong; uniform float uShort; uniform float uQuick; uniform float uHide; uniform float uClip; uniform float uSoft;
    uniform mat4 uBack; uniform float uFresh; uniform float uHadZ;
    uniform int uCount; uniform vec4 uMover[ ${MOVERS} ]; uniform mat4 uMoved[ ${MOVERS} ]; uniform vec2 uFloor[ ${MOVERS} ];

    // Brightness and two colour differences: neighbours differ mostly in the
    // first, so a box drawn round them here is far tighter than one in RGB.
    vec3 ycc( vec3 c ) { return vec3( dot( c, vec3( 0.25, 0.5, 0.25 ) ), 0.5 * ( c.r - c.b ), dot( c, vec3( - 0.25, 0.5, - 0.25 ) ) ); }
    vec3 rgb( vec3 y ) { float t = y.x - y.z; return vec3( t + y.y, y.x + y.z, t - y.y ); }

    // A cubic through the old picture: linear filtering would blur it a little
    // more on every frame it is carried forward, and it is carried for many.
    // Alpha is how sure the picture was there, out of the middle read.
    vec4 old( vec2 uv ) {
      vec2 p = uv * uOut.xy;
      vec2 c = floor( p - 0.5 ) + 0.5;
      vec2 f = p - c;
      vec2 w0 = f * ( - 0.5 + f * ( 1.0 - 0.5 * f ) );
      vec2 w3 = f * f * ( - 0.5 + 0.5 * f );
      vec2 w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) );
      vec2 wm = 1.0 - w0 - w3;
      vec2 m = ( c + w2 / wm ) * uOut.zw, a = ( c - 1.0 ) * uOut.zw, b = ( c + 2.0 ) * uOut.zw;
      vec4 k = vec4( wm.x * w0.y, w0.x * wm.y, w3.x * wm.y, wm.x * w3.y );
      float km = wm.x * wm.y;
      vec4 mid = textureLod( tPast, m, 0.0 );
      vec3 s = mid.rgb * km
        + textureLod( tPast, vec2( m.x, a.y ), 0.0 ).rgb * k.x + textureLod( tPast, vec2( a.x, m.y ), 0.0 ).rgb * k.y
        + textureLod( tPast, vec2( b.x, m.y ), 0.0 ).rgb * k.z + textureLod( tPast, vec2( m.x, b.y ), 0.0 ).rgb * k.w;
      return vec4( max( s / ( km + k.x + k.y + k.z + k.w ), 0.0 ), mid.a );
    }

    void main() {
      // Where this big pixel's centre falls in the small picture.
      vec2 q = vUv * uIn.xy + uJit.xy;
      ivec2 at = ivec2( floor( q ) );
      ivec2 top = ivec2( uIn.xy ) - 1;
      vec2 d0 = vec2( at ) + 0.5 - q;
      vec3 m1 = vec3( 0.0 ), m2 = vec3( 0.0 ), wide = vec3( 0.0 ), tight = vec3( 0.0 );
      float ww = 0.0, wt = 0.0, z = 1e9, own = 0.0;
      vec2 dz = vec2( 0.0 );
      for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) {
        vec4 s = texelFetch( tNow, clamp( at + ivec2( x, y ), ivec2( 0 ), top ), 0 );
        vec3 c = ycc( s.rgb );
        vec2 d = d0 + vec2( x, y );
        float r = dot( d, d );
        // Two bell curves, a broad and a narrow, without the exponentials.
        float a = max( 0.0, 1.0 - r * 0.385 ), b = max( 0.0, 1.0 - r * uTune.x );
        a *= a; a *= a; b *= b; b *= b;
        m1 += c; m2 += c * c;
        wide += c * a; ww += a;
        tight += c * b; wt += b;
        if ( x == 0 && y == 0 ) own = s.a;
        if ( s.a < z ) { z = s.a; dz = d; }
      }
      wide /= ww; tight /= wt;
      vec3 mean = m1 / 9.0;
      vec3 dev = sqrt( max( m2 / 9.0 - mean * mean, 0.0 ) ) + 0.003;
      float near = exp( - uTune.y * dot( d0, d0 ) * uOut.x * uIn.z * uOut.x * uIn.z );

      // Beside an edge, whatever is in front decides how the pixel moves, so that
      // an edge travels with the thing it is the edge of. Anywhere else a pixel
      // goes by its own depth: borrowing a neighbour's on a sloping floor is a
      // tenth of a pixel wrong, always the same way, and that adds up to a smear.
      if ( own < z * 1.06 + 0.02 ) { z = own; dz = d0; }

      vec2 here = vUv + dz * uIn.zw;
      vec3 p = vec3( ( here * 2.0 - 1.0 ) * uProj.xy, - 1.0 );
      bool sky = z > ${(SKY_Z * 0.8).toFixed(1)};
      if ( ! sky ) p *= z;
      vec4 was = uBack * vec4( p, sky ? 0.0 : 1.0 );
      vec2 uv = vUv + was.xy / max( was.w, 1e-4 ) * 0.5 + 0.5 - here;
      bool quick = false, shade = false;
      float brief = uQuick;
      if ( ! sky && uFresh < 0.5 ) {
        float y = dot( uUp, vec4( p, 1.0 ) );
        for ( int i = 0; i < ${MOVERS}; i ++ ) {
          if ( i >= uCount ) break;
          if ( distance( p, uMover[ i ].xyz ) < uMover[ i ].w ) {
            // The ground is not going anywhere, but the shadow on it is.
            if ( y < uFloor[ i ].x ) { shade = true; break; }
            // In the ball, but is it him or the grass he is running through?
            // Both answers are looked up and the likelier one is believed.
            vec4 m = uMoved[ i ] * vec4( p, 1.0 );
            vec2 um = vUv + m.xy / max( m.w, 1e-4 ) * 0.5 + 0.5 - here;
            vec3 a = abs( ycc( textureLod( tPast, uv, 0.0 ).rgb ) - mean ) / dev, b = abs( ycc( textureLod( tPast, um, 0.0 ).rgb ) - mean ) / dev;
            float sa = a.x + a.y + a.z, sb = b.x + b.y + b.z;
            if ( m.w <= 0.0 || sb < uPick.x || sa > sb * uPick.y ) { was = m; uv = um; quick = true; brief = uFloor[ i ].y; }
            break;
          }
        }
      }
      bool lost = uFresh > 0.5 || was.w <= 0.0 || any( lessThan( uv, vec2( 0.0 ) ) ) || any( greaterThan( uv, vec2( 1.0 ) ) );
      if ( lost ) { gl_FragColor = vec4( clamp( rgb( wide ), 0.0, 1.0 ), 0.25 * near + 0.05 ); return; }

      vec4 then = old( uv );
      float sure = then.a * uLong;
      // Was something in front of it last frame? Then what is remembered there
      // is a picture of that something, and hardly worth keeping.
      if ( uHadZ > 0.5 && ! sky ) {
        float before = texelFetch( tWas, clamp( ivec2( floor( uv * uIn.xy + uJit.zw ) ), ivec2( 0 ), top ), 0 ).a;
        if ( before < was.w * 0.93 - 0.05 ) sure *= uHide;
      }
      float speed = length( ( uv - vUv ) * uOut.xy );
      sure = min( sure, quick || shade ? brief : mix( uLong, uShort, smoothstep( 0.1, 2.0, speed ) ) );
      // Fingers bend in ways nobody told us about, so the hand is remembered only
      // briefly - and too short a memory shows the small picture's own steps along
      // its outline. A softer look at the neighbours there takes them out.
      if ( brief <= uQuick && ( quick || shade ) ) tight = mix( tight, wide, uSoft );
      vec3 box = dev * mix( uTune.z, uTune.w, smoothstep( 0.05, 0.8, speed ) );
      vec3 o = ycc( then.rgb );
      // Sweets bob and spin, dozens at a time, and nobody tells us about them. But
      // they are the brightest colours in the world, and a red stripe remembered
      // where a white one is now is not something a leaf or a stone ever does.
      sure *= 1.0 - uHue.x * smoothstep( uHue.y, uHue.y * 3.0, length( o.yz - wide.yz ) );
      o -= mean;
      vec3 k = abs( o ) / box;
      float far = max( k.x, max( k.y, k.z ) );
      if ( far > 1.0 ) { o /= far; sure *= mix( 1.0, uClip, min( far - 1.0, 1.0 ) ); }
      vec3 c = ( ( mean + o ) * sure + tight * near ) / ( sure + near );
      gl_FragColor = vec4( clamp( rgb( c ), 0.0, 1.0 ), min( ( sure + near ) / uLong, 1.0 ) );
    }`);

  /** Forgets everything seen so far. Call it whenever the picture jumps. */
  function cut() { age = 0; }

  function resize(nw, nh) {
    if (nw === w && nh === h) return;
    w = nw;
    h = nh;
    past[0].setSize(w, h);
    past[1].setSize(w, h);
    u.uOut.value.set(w, h, 1 / w, 1 / h);
    cut();
  }

  /** Nudges the camera for the frame about to be drawn. release() puts it back. */
  function nudge(iw, ih) {
    SKY.uMip.value = Math.log2(iw / w) + tune.lean;
    const n = NUDGE[frame % NUDGE.length];
    jit.set(n[0], n[1], jit.x, jit.y);
    keepProj.copy(camera.projectionMatrix);
    keepProjInv.copy(camera.projectionMatrixInverse);
    const e = camera.projectionMatrix.elements;
    e[8] -= (2 * jit.x) / iw;
    e[9] -= (2 * jit.y) / ih;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  /** Nothing outside the drawing of the scene may ever see the nudge. */
  function release() {
    SKY.uMip.value = 0;
    camera.projectionMatrix.copy(keepProj);
    camera.projectionMatrixInverse.copy(keepProjInv);
  }

  function follow() {
    let n = 0;
    for (let i = 0; i < movers.length; i++) {
      const m = movers[i];
      const p = m.getPos();
      if (!p || !Number.isFinite(p.x + p.y + p.z)) { m.known = false; continue; }
      const dx = p.x - m.x;
      const dy = p.y - m.y;
      const dz = p.z - m.z;
      const step = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
      const known = m.known;
      const body = m.body();
      // Where it was, as a change of place: this frame's pose undone, last frame's put on.
      if (body) {
        if (m.had === body) _back.copy(body.matrixWorld).invert().premultiply(m.pose);
        else _back.makeTranslation(-dx, -dy, -dz);
        m.pose.copy(body.matrixWorld);
      } else _back.makeTranslation(-dx, -dy, -dz);
      m.had = body;
      m.x = p.x;
      m.y = p.y;
      m.z = p.z;
      m.known = true;
      if (n >= MOVERS || (known && step < 1e-5 && !body)) continue;
      const r = m.radius();
      _v4.set(p.x, p.y + r * 0.5, p.z, 1).applyMatrix4(camera.matrixWorldInverse);
      if (_v4.z > r || _v4.z < -120) continue;    // behind the lens, or too far off to matter
      u.uMover.value[n].set(_v4.x, _v4.y, _v4.z, r);
      // Just arrived, or put somewhere else: it was nowhere last frame, and a
      // step this long lands off the picture, which reads as "nothing known".
      const to = u.uMoved.value[n];
      if (!known || step > LEAP) to.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1);
      else to.multiplyMatrices(wasVP, _back).multiply(camera.matrixWorld);
      u.uFloor.value[n].set(p.y + 0.04, u.uQuick.value);
      n++;
    }
    if (tune.swarm) n = followSwarms(n);
    u.uCount.value = n;
  }

  function followSwarms(n) {
    let found = 0;
    for (const getGroup of swarms) {
      const g = getGroup();
      if (!g || !g.visible) continue;
      for (const o of g.children) {
        if (!o.visible || !o.isMesh) continue;
        const e = o.matrixWorld.elements;
        const x = e[12] - _at.x;
        const z = e[14] - _at.z;
        const far = x * x + z * z;
        if (far > SWARM_NEAR * SWARM_NEAR) continue;
        // The nearest few, kept in order as they are met.
        let i = found < SWARM ? found++ : (far < near[SWARM - 1].far ? SWARM - 1 : -1);
        if (i < 0) continue;
        const slot = near[i];
        for (; i > 0 && near[i - 1].far > far; i--) near[i] = near[i - 1];
        near[i] = slot;
        slot.o = o;
        slot.far = far;
      }
    }
    for (let i = 0; i < found; i++) {
      const o = near[i].o;
      near[i].o = null;
      let c = cards.get(o);
      if (!c) { c = { pose: new THREE.Matrix4(), frame: -9 }; cards.set(o, c); }
      const e = o.matrixWorld.elements;
      const p = c.pose.elements;
      const step = Math.abs(e[12] - p[12]) + Math.abs(e[13] - p[13]) + Math.abs(e[14] - p[14]);
      const known = c.frame === frame - 1 && step < 1;
      if (known) _back.copy(o.matrixWorld).invert().premultiply(c.pose);
      c.pose.copy(o.matrixWorld);
      c.frame = frame;
      if (!known || n >= MOVERS) continue;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const b = o.geometry.boundingSphere;
      _v4.set(b.center.x, b.center.y, b.center.z, 1).applyMatrix4(o.matrixWorld);
      const r = b.radius * o.matrixWorld.getMaxScaleOnAxis() * 1.03;
      const low = _v4.y - r;
      _v4.applyMatrix4(camera.matrixWorldInverse);
      if (_v4.z > r) continue;
      u.uMover.value[n].set(_v4.x, _v4.y, _v4.z, r);
      u.uMoved.value[n].multiplyMatrices(wasVP, _back).multiply(camera.matrixWorld);
      u.uFloor.value[n].set(low, u.uStiff.value);
      n++;
    }
    return n;
  }

  /**
   * One more frame into the memory, and the full-size picture out.
   * @param {THREE.Texture} now  the small picture, with view distance in alpha
   * @param {THREE.Texture|null} was  last frame's, if it is the same size
   */
  function run(now, was, iw, ih) {
    camera.getWorldPosition(_at);
    camera.matrixWorld.decompose(_at, _q, _s);
    // Belt and braces. Whoever moves the camera is meant to call cut(), but a
    // jump nobody announced must not smear one place across another.
    if (age > 0 && (_at.distanceToSquared(wasAt) > 4 || Math.abs(_q.dot(wasQ)) < 0.97)) age = 0;
    wasVP.multiplyMatrices(wasProj, wasView);
    follow();
    u.uIn.value.set(iw, ih, 1 / iw, 1 / ih);
    u.uBack.value.multiplyMatrices(wasVP, camera.matrixWorld);
    u.uFresh.value = age === 0 ? 1 : 0;
    u.uHadZ.value = was && age > 0 ? 1 : 0;
    u.tNow.value = now;
    u.tWas.value = was || now;
    u.tPast.value = past[turn].texture;
    turn ^= 1;
    fx.pass(mat, past[turn]);
    wasProj.copy(camera.projectionMatrix);
    wasView.copy(camera.matrixWorldInverse);
    wasAt.copy(_at);
    wasQ.copy(_q);
    frame++;
    age++;
    return past[turn].texture;
  }

  return {
    addMover, addSwarm, cut, resize, nudge, release, run, tune, uniforms: u, materials: [mat], targets: past,
    get age() { return age; },
    get jitter() { return jit; },
  };
}
