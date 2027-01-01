import * as THREE from 'three';
import { SKY } from './atmosphere.js';
import { createMotion } from './motion.js';
import { SEE } from './see.js';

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
 *                  Protector, the sweets and whoever else has registered move on
 *                  their own; motion.js writes down where each point of them was.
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

/** Things followed as a ball, because nobody gave us the thing itself. */
const MOVERS = 6;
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
 *
 * Nothing but the picture, that is: the argument costs something on every read
 * even when it is nought, a quarter of a frame on the lowest level. So the chunks
 * are only touched where there is going to be an upscaler.
 */
SKY.uMip = { value: 0 };             // shared with every material, the way the sky is
let sharp = false;
function readSharp() {
  if (sharp) return;
  sharp = true;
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

  // A leaf cut out by coverage leaves a broken number in alpha at its rim, meant
  // for a multisampled picture. The small one is not, and keeps word of its own
  // there: see.js marks what opens up. So a leaf is either there or it is not.
  THREE.ShaderChunk.alphatest_fragment += /* glsl */`
#ifdef ALPHA_TO_COVERAGE
  if ( uMip != 0.0 ) diffuseColor.a = 1.0;
#endif
`;
}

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
 * @param {object} fx      { renderer, mat, pass, half, common } from post.js: how a full-screen pass is made and run
 * @param {THREE.PerspectiveCamera} camera
 */
export function createUpscaler(fx, camera) {
  readSharp();          // before anything in the world is built
  const past = [fx.half(), fx.half()];
  let turn = 0;
  let w = 0;
  let h = 0;

  /** Open to the suites, which are how these numbers were chosen. */
  const tune = { lean: LEAN };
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
  const motion = createMotion(fx.renderer, camera, fx.common);

  /* ------------------------------------------------------- things that move */
  const movers = [];
  /**
   * Tells the picture that something moves by itself, so that it is followed
   * instead of smeared. Give it the thing and every point of it is followed,
   * bones and all: nothing else is needed, and the first two may be null.
   * Without it, whatever is in a ball is followed as if it were one stiff lump.
   * @param {() => ({x:number,y:number,z:number}|null)} getPos  the point on the
   *   ground it stands on, or null while it is away
   * @param {number|(() => number)} radius  metres. The ball stands on that point
   *   and sinks half its radius into the ground, and the ground itself is left out.
   * @param {THREE.Object3D|(() => THREE.Object3D|null)} [body]  the thing itself
   * @returns {() => void} call it to stop following
   */
  function addMover(getPos, radius, body) {
    if (body) return motion.add(typeof body === 'function' ? body : () => body);
    const m = { getPos, radius: typeof radius === 'function' ? radius : () => radius, x: 0, y: 0, z: 0, known: false };
    movers.push(m);
    return () => { const i = movers.indexOf(m); if (i >= 0) movers.splice(i, 1); };
  }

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
    uFloor: { value: new Array(MOVERS).fill(0) },       // the ground it stands on
    tMove: { value: motion.target.texture },
    // All of these were chosen by measuring against the same frame drawn with
    // sixteen samples a pixel, standing and running: see tools/lens.mjs.
    // How narrow the sharp look at the new picture is, how fast a sample counts
    // for less the farther it landed, and how far from its neighbours a
    // remembered colour may stray, at rest and on the move. On somebody who moves
    // by themselves it is kept on a shorter lead still.
    uTune: { value: new THREE.Vector4(1.2, 0.8, 1.9, 1.1) }, uLead: { value: 0.8 },
    // Frames a pixel may remember: standing still, moving across the picture,
    // on something followed point by point, and on something followed as a lump.
    uLong: { value: 20 }, uShort: { value: 4 }, uBody: { value: 2.5 }, uQuick: { value: 2 },
    uWave: { value: new THREE.Vector2(4, 9) },           // and on a wave, near and far: fewer and it crawls, more and the surf smears
    // Where things open up so that the hand can be seen, and frames remembered there.
    // Few: he and the street go different ways, and a long memory of both is of neither.
    uSee: SEE, tMark: { value: fx.main.texture }, uGlass: { value: 2 },
    // What is left of that memory where something else stood in front a frame
    // ago, and where the remembered colour had to be pulled back.
    uHide: { value: 0.15 }, uClip: { value: 0.45 },
    // Him, or the grass he runs through? "Him" is believed when it fits this
    // well, and otherwise unless the grass fits twice as well.
    uPick: { value: new THREE.Vector2(2.5, 0.5) },
    // How much is forgotten when the remembered hue is the wrong one, and how
    // far off it has to be before that starts.
    uHue: { value: new THREE.Vector2(0.85, 0.05) },
  };

  const mat = fx.mat('post-upscale', u, /* glsl */`
    varying vec2 vUv;
    uniform sampler2D tNow; uniform sampler2D tWas; uniform sampler2D tPast;
    uniform vec4 uIn; uniform vec4 uOut; uniform vec4 uJit; uniform vec4 uProj; uniform vec4 uUp; uniform vec4 uTune; uniform vec2 uPick; uniform vec2 uHue;
    uniform float uLong; uniform float uShort; uniform float uBody; uniform vec4 uSee; uniform sampler2D tMark; uniform float uGlass; uniform float uLead; uniform float uQuick; uniform vec2 uWave; uniform float uHide; uniform float uClip;
    uniform mat4 uBack; uniform float uFresh; uniform float uHadZ;
    uniform int uCount; uniform vec4 uMover[ ${MOVERS} ]; uniform mat4 uMoved[ ${MOVERS} ]; uniform float uFloor[ ${MOVERS} ]; uniform sampler2D tMove;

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
      float wm = 0.0, ww = 0.0, wt = 0.0, z = 1e9, own = 0.0;
      vec2 dz = vec2( 0.0 );
      ivec2 who = at;
      for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) {
        vec4 s = texelFetch( tNow, clamp( at + ivec2( x, y ), ivec2( 0 ), top ), 0 );
        vec3 c = ycc( s.rgb );
        vec2 d = d0 + vec2( x, y );
        float r = dot( d, d );
        // Two bell curves, a broad and a narrow, without the exponentials.
        float a = max( 0.0, 1.0 - r * 0.385 ), b = max( 0.0, 1.0 - r * uTune.x );
        a *= a; b *= b; b *= b;
        // The neighbourhood fades out toward its rim. One that began and ended at
        // whole small pixels jumped from one to the next, and a shadow sliding over
        // sand came out woven like a basket.
        m1 += c * a; m2 += c * c * a; wm += a;
        a *= a;
        wide += c * a; ww += a;
        tight += c * b; wt += b;
        if ( x == 0 && y == 0 ) own = s.a;
        if ( s.a < z ) { z = s.a; dz = d; who = at + ivec2( x, y ); }
      }
      wide /= ww; tight /= wt;
      vec3 mean = m1 / wm;
      vec3 dev = sqrt( max( m2 / wm - mean * mean, 0.0 ) ) + 0.003;
      float near = exp( - uTune.y * dot( d0, d0 ) * uOut.x * uIn.z * uOut.x * uIn.z );

      // Beside an edge, whatever is in front decides how the pixel moves, so that
      // an edge travels with the thing it is the edge of. Anywhere else a pixel
      // goes by its own depth: borrowing a neighbour's on a sloping floor is a
      // tenth of a pixel wrong, always the same way, and that adds up to a smear.
      if ( own < z * 1.06 + 0.02 ) { z = own; dz = d0; who = at; }

      // Full of holes so that the hand shows through it (see.js)? How full is known,
      // so what is near and what is behind are each averaged by themselves and laid
      // over one another by that much: glass, where there were dots. It moves the
      // way the thing behind it does, which is the thing you are trying to see,
      // once there is more of that than of him.
      float gone = uSee.w <= 0.0 ? 0.0 : ( 1.0 - smoothstep( 0.45, 1.0, distance( q, uSee.xy ) / uSee.w ) ) * ( 1.0 - smoothstep( uSee.z - 1.5, uSee.z - 0.7, z ) );
      // A tree or a canoe is never opened up, and says so. Nor is a wave, which leaves
      // nought: water has no place of its own to be followed to, so it is remembered briefly.
      float mark = texelFetch( tMark, clamp( who, ivec2( 0 ), top ), 0 ).a;
      bool wave = mark < 0.17 && z < 1e3;
      if ( gone > 0.0 && ( wave || mark > 0.85 ) ) gone = 0.0;
      bool glass = false;
      if ( gone > 0.01 ) {
        vec4 front = vec4( 0.0 ), back = vec4( 0.0 );
        float most = 0.0, edge = z * 1.15, much = 0.0;
        for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) {
          ivec2 i = clamp( at + ivec2( x, y ), ivec2( 0 ), top );
          vec4 s = texelFetch( tNow, i, 0 );
          vec2 d = d0 + vec2( x, y );
          float a = max( 0.0, 1.0 - dot( d, d ) * uTune.x * 0.5 ) + 0.01;
          a *= a;
          // By the mark as well: the street at his heels is as near as he is.
          if ( s.a < edge && texelFetch( tMark, i, 0 ).a < 0.85 ) { front += vec4( ycc( s.rgb ), 1.0 ) * a; much += 1.0 / 9.0; }
          else {
            back += vec4( ycc( s.rgb ), 1.0 ) * a;
            if ( gone > 0.5 && a > most ) { most = a; z = s.a; dz = d; who = at + ivec2( x, y ); }
          }
        }
        glass = back.a > 0.0;
        if ( glass ) {
          // Far less of him here than the holes leave? Then this is his outline.
          // Counted evenly, since the pattern puts the right number of holes in
          // every nine: weighed, one hole in the middle looks like an edge.
          float cov = front.a / ( front.a + back.a );
          wide = tight = mean = mix( front.rgb / max( front.a, 1e-5 ), back.rgb / back.a, mix( gone, 1.0 - cov, smoothstep( 0.15, 0.4, 1.0 - gone - much ) ) );
          near += 1.0;   // nine pixels of it, not one
        } else near *= 1.0 - 0.6 * min( gone * 5.0, 1.0 );
      }

      vec2 here = vUv + dz * uIn.zw;
      vec3 p = vec3( ( here * 2.0 - 1.0 ) * uProj.xy, - 1.0 );
      bool sky = z > ${(SKY_Z * 0.8).toFixed(1)};
      if ( ! sky ) p *= z;
      vec4 was = uBack * vec4( p, sky ? 0.0 : 1.0 );
      vec2 uv = vUv + was.xy / max( was.w, 1e-4 ) * 0.5 + 0.5 - here;
      // Something that moves by itself has said where it was, point by point.
      vec4 own1 = texelFetch( tMove, clamp( who, ivec2( 0 ), top ), 0 );
      bool body = own1.a > 0.5, quick = false;
      if ( body ) { uv = vUv + own1.xy; was.w = own1.z; }
      else if ( ! sky ) for ( int i = 0; i < ${MOVERS}; i ++ ) {
        if ( i >= uCount ) break;
        if ( distance( p, uMover[ i ].xyz ) < uMover[ i ].w ) {
          // The ground is not going anywhere.
          if ( dot( uUp, vec4( p, 1.0 ) ) < uFloor[ i ] ) break;
          // In the ball, but is it him or the grass he is running through?
          // Both answers are looked up and the likelier one is believed.
          vec4 m = uMoved[ i ] * vec4( p, 1.0 );
          vec2 um = vUv + m.xy / max( m.w, 1e-4 ) * 0.5 + 0.5 - here;
          vec3 a = abs( ycc( textureLod( tPast, uv, 0.0 ).rgb ) - mean ) / dev, b = abs( ycc( textureLod( tPast, um, 0.0 ).rgb ) - mean ) / dev;
          float sa = a.x + a.y + a.z, sb = b.x + b.y + b.z;
          if ( m.w <= 0.0 || sb < uPick.x || sa > sb * uPick.y ) { was = m; uv = um; quick = true; }
          break;
        }
      }
      bool lost = uFresh > 0.5 || was.w <= 0.0 || any( lessThan( uv, vec2( 0.0 ) ) ) || any( greaterThan( uv, vec2( 1.0 ) ) );
      if ( lost ) { gl_FragColor = vec4( clamp( rgb( wide ), 0.0, 1.0 ), 0.25 * near + 0.05 ); return; }

      vec4 then = old( uv );
      float sure = then.a * uLong;
      // Was something in front of it last frame? Then what is remembered there
      // is a picture of that something, and hardly worth keeping.
      if ( uHadZ > 0.5 && ! sky && ! glass ) {
        float before = texelFetch( tWas, clamp( ivec2( floor( uv * uIn.xy + uJit.zw ) ), ivec2( 0 ), top ), 0 ).a;
        if ( before < was.w * 0.93 - 0.05 ) sure *= uHide;
      }
      float speed = length( ( uv - vUv ) * uOut.xy );
      sure = gone > 0.01 ? min( sure, uGlass ) : min( sure, quick ? uQuick : mix( body ? uLong * 0.5 : uLong, body ? uBody : uShort, smoothstep( 0.1, 2.0, speed ) ) );
      if ( wave ) sure = min( sure, mix( uWave.x, uWave.y, smoothstep( 8.0, 45.0, z ) ) );
      // Where the holes are few, most pixels have none in reach. They take the word
      // of the ones that do.
      dev += 0.3 * max( gone, 0.5 * smoothstep( 0.0, 0.15, gone ) ) * ( 1.0 - gone );
      vec3 box = dev * mix( uTune.z, body || wave ? uLead : uTune.w, wave ? 1.0 : smoothstep( 0.05, 0.8, speed ) );
      vec3 o = ycc( then.rgb );
      // Sweets bob and spin, dozens at a time, and only the nearest are followed.
      // But they are the brightest colours in the world, and a red stripe remembered
      // where a white one is now is not something a leaf or a stone ever does.
      if ( gone < 0.01 ) sure *= 1.0 - uHue.x * smoothstep( uHue.y, uHue.y * 3.0, length( o.yz - wide.yz ) );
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
      m.x = p.x;
      m.y = p.y;
      m.z = p.z;
      m.known = true;
      if (n >= MOVERS || (known && step < 1e-5)) continue;
      const r = m.radius();
      _v4.set(p.x, p.y + r * 0.5, p.z, 1).applyMatrix4(camera.matrixWorldInverse);
      if (_v4.z > r || _v4.z < -120) continue;    // behind the lens, or too far off to matter
      u.uMover.value[n].set(_v4.x, _v4.y, _v4.z, r);
      // Just arrived, or put somewhere else: it was nowhere last frame, and a
      // step this long lands off the picture, which reads as "nothing known".
      const to = u.uMoved.value[n];
      if (!known || step > LEAP) to.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1);
      else to.multiplyMatrices(wasVP, _back.makeTranslation(-dx, -dy, -dz)).multiply(camera.matrixWorld);
      u.uFloor.value[n] = p.y + 0.04;
      n++;
    }
    u.uCount.value = n;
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
    motion.draw(wasVP, jit);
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
    addMover, addSwarm: motion.addSwarm, addSway: motion.addSway, cut, resize, nudge, release, run, tune, motion, uniforms: u, materials: [mat], targets: [...past, motion.target],
    /** The small picture is this big now. */
    small(iw, ih) { motion.target.setSize(iw, ih); },
    dispose() { motion.dispose(); for (const t of past) t.dispose(); mat.dispose(); },
    get age() { return age; },
    get jitter() { return jit; },
  };
}
